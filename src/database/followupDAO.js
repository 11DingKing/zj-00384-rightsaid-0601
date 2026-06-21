const {
  getDb,
  FOLLOWUP_TYPES,
  FOLLOWUP_TYPE_LABELS,
  FOLLOWUP_STATUSES,
  FOLLOWUP_STATUS_LABELS,
  REMINDER_TYPES,
  REMINDER_TYPE_LABELS,
  REMINDER_STATUSES,
  REMINDER_STATUS_LABELS,
  PRIORITY_LABELS,
  TICKET_TYPES,
  TICKET_TYPE_LABELS,
  CLAIM_STATUSES,
  nowDateTime,
  checkDocumentsComplete,
  calculateSLAStatus,
  calculateRemainingHours,
  formatHoursHuman,
  PRIORITY_LEVELS,
} = require("./constants");

const CATEGORY_LABELS = {
  insurance: "保险类",
  subsidy: "补贴类",
  welfare: "帮扶救助类",
};

class FollowupDAO {
  constructor() {
    this.db = getDb();
  }

  _enrichFollowup(f) {
    if (!f) return null;
    f.plan_type_label = FOLLOWUP_TYPE_LABELS[f.plan_type] || f.plan_type;
    f.status_label = FOLLOWUP_STATUS_LABELS[f.status] || f.status;
    f.priority_label = PRIORITY_LABELS[f.priority] || f.priority;
    if (f.category) f.category_label = CATEGORY_LABELS[f.category] || f.category;
    if (f.due_date) {
      f.remaining_hours = calculateRemainingHours(f.due_date);
      f.remaining_human = formatHoursHuman(f.remaining_hours);
      if (!f.completed_at && f.status !== FOLLOWUP_STATUSES.CANCELLED) {
        if (f.status === FOLLOWUP_STATUSES.COMPLETED) {
          f.overdue_status = "completed";
        } else {
          const rh = f.remaining_hours;
          if (rh <= 0) f.overdue_status = "overdue";
          else if (rh <= 24) f.overdue_status = "warning";
          else f.overdue_status = "normal";
        }
      } else {
        f.overdue_status = f.status;
      }
    }
    return f;
  }

  _enrichReminder(r) {
    if (!r) return null;
    r.reminder_type_label = REMINDER_TYPE_LABELS[r.reminder_type] || r.reminder_type;
    r.status_label = REMINDER_STATUS_LABELS[r.status] || r.status;
    r.priority_label = PRIORITY_LABELS[r.priority] || r.priority;
    return r;
  }

  createPlan(data) {
    const {
      ticket_id,
      claim_id,
      worker_id,
      specialist_id,
      plan_type,
      title,
      description,
      due_date,
      priority,
      related_policy_id,
      source_type,
      source_id,
      creator_id,
      creator_name,
    } = data;
    if (!worker_id) throw new Error("家政人员ID不能为空");
    if (!plan_type || !Object.values(FOLLOWUP_TYPES).includes(plan_type)) {
      throw new Error("跟进类型（plan_type）无效");
    }
    if (!title || !String(title).trim()) throw new Error("跟进标题不能为空");
    if (!due_date) throw new Error("截止日期（due_date）不能为空");

    const stmt = this.db.prepare(`
      INSERT INTO followup_plans (ticket_id, claim_id, worker_id, specialist_id, plan_type, title, description, due_date, status, priority, related_policy_id, source_type, source_id, creator_id, creator_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      ticket_id || null,
      claim_id || null,
      worker_id,
      specialist_id || null,
      plan_type,
      title,
      description || null,
      due_date,
      FOLLOWUP_STATUSES.PENDING,
      priority || PRIORITY_LEVELS.NORMAL,
      related_policy_id || null,
      source_type || "manual",
      source_id || null,
      creator_id || null,
      creator_name || null,
    );
    const planId = info.lastInsertRowid;
    if (specialist_id) {
      this._autoCreateReminderForPlan(planId, specialist_id, title, due_date, priority);
    }
    return this.getPlan(planId);
  }

  _autoCreateReminderForPlan(plan_id, specialist_id, title, due_date, priority) {
    const rstmt = this.db.prepare(`
      INSERT INTO reminders (specialist_id, followup_id, reminder_type, title, content, priority, status, due_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    rstmt.run(
      specialist_id,
      plan_id,
      REMINDER_TYPES.FOLLOWUP_DUE,
      `【跟进任务】${title}`,
      `您有一项跟进任务「${title}」将于 ${due_date} 到期，请及时处理。`,
      priority || PRIORITY_LEVELS.NORMAL,
      REMINDER_STATUSES.UNREAD,
      due_date,
    );
  }

  generatePlansForTicket(ticket_id, operator_id, operator_name) {
    const ticket = this.db
      .prepare(
        `
      SELECT t.*, dw.name as worker_name, p.policy_code, p.policy_name, p.category, p.required_documents
      FROM tickets t
      LEFT JOIN domestic_workers dw ON t.worker_id = dw.id
      LEFT JOIN welfare_policies p ON t.policy_reference LIKE '%' || p.policy_code || '%' OR p.id IN (
        SELECT wp.policy_id FROM worker_policies wp WHERE wp.worker_id = t.worker_id
      )
      WHERE t.id = ?
      LIMIT 1
    `,
      )
      .get(ticket_id);
    if (!ticket) throw new Error("工单不存在");
    const created = [];
    const specialist_id = ticket.specialist_id;
    const now = new Date();

    if (ticket.status === "escalated") {
      const escalateDate = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
      created.push(
        this.createPlan({
          ticket_id,
          worker_id: ticket.worker_id,
          specialist_id: ticket.escalated_to || specialist_id,
          plan_type: FOLLOWUP_TYPES.ESCALATION,
          title: `工单升级跟进 - ${ticket.ticket_no}`,
          description: `工单已升级处理，需在3个工作日内完成上级介入，并记录处理进展。升级原因：${ticket.escalated_reason || "请查阅工单详情"}`,
          due_date: escalateDate.toISOString().replace("T", " ").substring(0, 19),
          priority: ticket.risk_level === "extreme" || ticket.risk_level === "high" ? PRIORITY_LEVELS.URGENT : PRIORITY_LEVELS.HIGH,
          source_type: "auto",
          source_id: ticket_id,
          creator_id: operator_id,
          creator_name: operator_name || "系统自动生成",
        }),
      );
    }

    if (ticket.type === TICKET_TYPES.WORK_INJURY) {
      const rehabDate = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      created.push(
        this.createPlan({
          ticket_id,
          worker_id: ticket.worker_id,
          specialist_id,
          plan_type: FOLLOWUP_TYPES.REHABILITATION,
          title: `工伤康复回访 - ${ticket.worker_name || "家政人员"}`,
          description: "定期回访受伤人员，了解康复进度、医疗费用支付情况、是否有其他困难，同时确认意外险理赔进度。",
          due_date: rehabDate.toISOString().replace("T", " ").substring(0, 19),
          priority: ticket.risk_level === "extreme" ? PRIORITY_LEVELS.URGENT : PRIORITY_LEVELS.HIGH,
          source_type: "auto",
          source_id: ticket_id,
          creator_id: operator_id,
          creator_name: operator_name || "系统自动生成",
        }),
      );
    }

    if (ticket.policy_reference || ticket.type === TICKET_TYPES.WORK_INJURY) {
      const policyDate = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);
      created.push(
        this.createPlan({
          ticket_id,
          worker_id: ticket.worker_id,
          specialist_id,
          plan_type: FOLLOWUP_TYPES.POLICY_APPLY,
          title: `帮扶政策对接跟进 - ${ticket.worker_name || "家政人员"}`,
          description: ticket.policy_reference
            ? `已对接政策「${ticket.policy_reference}」，请确认是否已启动申领流程，跟进后续材料准备与审核进度。`
            : "请核查该人员可享受的帮扶政策，重点核查意外伤害保险、困难帮扶基金等，及时对接政策申领。",
          due_date: policyDate.toISOString().replace("T", " ").substring(0, 19),
          priority: PRIORITY_LEVELS.HIGH,
          source_type: "auto",
          source_id: ticket_id,
          creator_id: operator_id,
          creator_name: operator_name || "系统自动生成",
        }),
      );
    }

    const visitDate = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000);
    created.push(
      this.createPlan({
        ticket_id,
        worker_id: ticket.worker_id,
        specialist_id,
        plan_type: FOLLOWUP_TYPES.VISIT_RETURN,
        title: `诉求办结前回访 - ${ticket.worker_name || "家政人员"}`,
        description: "电话或线下回访，确认家政人员对调解进度是否满意，是否有新的诉求或困难需要协助。",
        due_date: visitDate.toISOString().replace("T", " ").substring(0, 19),
        priority: PRIORITY_LEVELS.NORMAL,
        source_type: "auto",
        source_id: ticket_id,
        creator_id: operator_id,
        creator_name: operator_name || "系统自动生成",
      }),
    );

    if (ticket.involved_amount && ticket.involved_amount > 0) {
      const payDate = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
      created.push(
        this.createPlan({
          ticket_id,
          worker_id: ticket.worker_id,
          specialist_id,
          plan_type: FOLLOWUP_TYPES.PAYMENT_FOLLOW,
          title: `款项到账跟进 - 涉及金额${ticket.involved_amount}元`,
          description: "调解协议达成或裁决生效后，跟进约定款项是否按时到账，确认收款凭证。",
          due_date: payDate.toISOString().replace("T", " ").substring(0, 19),
          priority: PRIORITY_LEVELS.HIGH,
          source_type: "auto",
          source_id: ticket_id,
          creator_id: operator_id,
          creator_name: operator_name || "系统自动生成",
        }),
      );
    }

    return created;
  }

  generatePlanForClaim(claim_id, operator_id, operator_name) {
    const claim = this.db
      .prepare(
        `
      SELECT pc.*, dw.name as worker_name, p.policy_code, p.policy_name, p.category, p.required_documents
      FROM policy_claims pc
      LEFT JOIN domestic_workers dw ON pc.worker_id = dw.id
      LEFT JOIN welfare_policies p ON pc.policy_id = p.id
      WHERE pc.id = ?
    `,
      )
      .get(claim_id);
    if (!claim) throw new Error("申领不存在");
    const results = [];
    const now = new Date();

    if (claim.status === CLAIM_STATUSES.PENDING || claim.status === CLAIM_STATUSES.REVIEWING) {
      const matCheck = checkDocumentsComplete(claim.required_documents, claim.submitted_documents);
      if (!matCheck.complete) {
        const matDate = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
        results.push(
          this.createPlan({
            claim_id,
            worker_id: claim.worker_id,
            specialist_id: claim.reviewed_by || null,
            plan_type: FOLLOWUP_TYPES.MATERIAL_COLLECTION,
            title: `补收申领材料 - ${claim.policy_name}`,
            description: `申领「${claim.claim_no}」缺少以下材料：${matCheck.missing.join("、") || "待补充材料"}，请尽快联系${claim.worker_name || "家政人员"}收集补充。`,
            due_date: matDate.toISOString().replace("T", " ").substring(0, 19),
            priority: PRIORITY_LEVELS.HIGH,
            related_policy_id: claim.policy_id,
            source_type: "auto",
            source_id: claim_id,
            creator_id: operator_id,
            creator_name: operator_name || "系统自动生成",
          }),
        );
        const rstmt = this.db.prepare(`
          INSERT INTO reminders (specialist_id, claim_id, reminder_type, title, content, priority, status, due_date)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        if (claim.reviewed_by) {
          rstmt.run(
            claim.reviewed_by,
            claim_id,
            REMINDER_TYPES.MATERIAL_MISSING,
            `【材料缺失】${claim.policy_name}-${claim.claim_no}`,
            `申领「${claim.claim_no}」缺少材料：${matCheck.missing.join("、") || "待补充"}。请及时跟进。`,
            PRIORITY_LEVELS.HIGH,
            REMINDER_STATUSES.UNREAD,
            matDate.toISOString().replace("T", " ").substring(0, 19),
          );
        }
      }
      const reviewDate = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);
      results.push(
        this.createPlan({
          claim_id,
          worker_id: claim.worker_id,
          specialist_id: claim.reviewed_by || null,
          plan_type: FOLLOWUP_TYPES.OTHER,
          title: `审核跟进 - ${claim.policy_name}`,
          description: `跟进「${claim.claim_no}」的审核进度，如需补充信息及时联系申领人，在规定时限内完成审核。`,
          due_date: reviewDate.toISOString().replace("T", " ").substring(0, 19),
          priority: PRIORITY_LEVELS.NORMAL,
          related_policy_id: claim.policy_id,
          source_type: "auto",
          source_id: claim_id,
          creator_id: operator_id,
          creator_name: operator_name || "系统自动生成",
        }),
      );
    }

    if (claim.status === CLAIM_STATUSES.APPROVED) {
      const payDate = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      results.push(
        this.createPlan({
          claim_id,
          worker_id: claim.worker_id,
          specialist_id: claim.reviewed_by || null,
          plan_type: FOLLOWUP_TYPES.PAYMENT_FOLLOW,
          title: `发放跟进 - ${claim.policy_name}`,
          description: `申领「${claim.claim_no}」已通过，批准金额${claim.approved_amount || 0}元，请跟进款项发放进度并确认申领人到账。`,
          due_date: payDate.toISOString().replace("T", " ").substring(0, 19),
          priority: PRIORITY_LEVELS.HIGH,
          related_policy_id: claim.policy_id,
          source_type: "auto",
          source_id: claim_id,
          creator_id: operator_id,
          creator_name: operator_name || "系统自动生成",
        }),
      );
    }

    return results;
  }

  getPlan(id) {
    const f = this.db
      .prepare(
        `
      SELECT fp.*,
        dw.name as worker_name, dw.phone as worker_phone,
        s.name as specialist_name, s.employee_id as specialist_emp_id,
        t.ticket_no, t.type as ticket_type, t.title as ticket_title,
        pc.claim_no,
        p.policy_code, p.policy_name, p.category
      FROM followup_plans fp
      LEFT JOIN domestic_workers dw ON fp.worker_id = dw.id
      LEFT JOIN specialists s ON fp.specialist_id = s.id
      LEFT JOIN tickets t ON fp.ticket_id = t.id
      LEFT JOIN policy_claims pc ON fp.claim_id = pc.id
      LEFT JOIN welfare_policies p ON fp.related_policy_id = p.id
      WHERE fp.id = ?
    `,
      )
      .get(id);
    return this._enrichFollowup(f);
  }

  listPlans(filter = {}) {
    const where = [];
    const params = [];
    if (filter.ticket_id) { where.push("fp.ticket_id = ?"); params.push(filter.ticket_id); }
    if (filter.claim_id) { where.push("fp.claim_id = ?"); params.push(filter.claim_id); }
    if (filter.worker_id) { where.push("fp.worker_id = ?"); params.push(filter.worker_id); }
    if (filter.specialist_id) { where.push("fp.specialist_id = ?"); params.push(filter.specialist_id); }
    if (filter.plan_type) { where.push("fp.plan_type = ?"); params.push(filter.plan_type); }
    if (filter.status) { where.push("fp.status = ?"); params.push(filter.status); }
    if (filter.priority) { where.push("fp.priority = ?"); params.push(filter.priority); }
    if (filter.category) { where.push("p.category = ?"); params.push(filter.category); }
    if (filter.keyword) {
      where.push("(fp.title LIKE ? OR fp.description LIKE ? OR dw.name LIKE ? OR t.ticket_no LIKE ? OR pc.claim_no LIKE ?)");
      const k = `%${filter.keyword}%`;
      params.push(k, k, k, k, k);
    }
    if (filter.overdue === "1" || filter.overdue === "true") {
      where.push("fp.status NOT IN ('completed','cancelled') AND fp.due_date < datetime('now','localtime')");
    } else if (filter.overdue === "warning") {
      where.push("fp.status NOT IN ('completed','cancelled') AND fp.due_date >= datetime('now','localtime') AND fp.due_date <= datetime('now','localtime','+24 hours')");
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    const orderSql = filter.order === "priority"
      ? `ORDER BY CASE fp.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, fp.due_date ASC`
      : "ORDER BY fp.due_date ASC";
    const limit = filter.limit ? `LIMIT ${parseInt(filter.limit)}` : "";
    const offset = filter.offset ? `OFFSET ${parseInt(filter.offset)}` : "";
    const rows = this.db
      .prepare(
        `
      SELECT fp.*,
        dw.name as worker_name, dw.phone as worker_phone,
        s.name as specialist_name,
        t.ticket_no, t.type as ticket_type, t.title as ticket_title,
        pc.claim_no,
        p.policy_code, p.policy_name, p.category
      FROM followup_plans fp
      LEFT JOIN domestic_workers dw ON fp.worker_id = dw.id
      LEFT JOIN specialists s ON fp.specialist_id = s.id
      LEFT JOIN tickets t ON fp.ticket_id = t.id
      LEFT JOIN policy_claims pc ON fp.claim_id = pc.id
      LEFT JOIN welfare_policies p ON fp.related_policy_id = p.id
      ${whereSql}
      ${orderSql}
      ${limit} ${offset}
    `,
      )
      .all(...params);
    return rows.map((r) => this._enrichFollowup(r));
  }

  countPlans(filter = {}) {
    const where = [];
    const params = [];
    if (filter.ticket_id) { where.push("ticket_id = ?"); params.push(filter.ticket_id); }
    if (filter.claim_id) { where.push("claim_id = ?"); params.push(filter.claim_id); }
    if (filter.worker_id) { where.push("worker_id = ?"); params.push(filter.worker_id); }
    if (filter.specialist_id) { where.push("specialist_id = ?"); params.push(filter.specialist_id); }
    if (filter.plan_type) { where.push("plan_type = ?"); params.push(filter.plan_type); }
    if (filter.status) { where.push("status = ?"); params.push(filter.status); }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    return this.db.prepare(`SELECT COUNT(*) as c FROM followup_plans ${whereSql}`).get(...params).c;
  }

  updatePlanStatus(id, status, operator_id, result, note) {
    const f = this.getPlan(id);
    if (!f) throw new Error("跟进计划不存在");
    if (!Object.values(FOLLOWUP_STATUSES).includes(status)) throw new Error("无效的跟进状态");
    const update = { status, updated_at: nowDateTime() };
    if (status === FOLLOWUP_STATUSES.COMPLETED) update.completed_at = nowDateTime();
    if (result) update.result = result;
    const sets = Object.keys(update).map((k) => `${k} = ?`).join(", ");
    const values = [...Object.values(update), id];
    this.db.prepare(`UPDATE followup_plans SET ${sets} WHERE id = ?`).run(...values);
    return this.getPlan(id);
  }

  updatePlan(id, data) {
    const f = this.getPlan(id);
    if (!f) throw new Error("跟进计划不存在");
    const allowed = ["title", "description", "due_date", "priority", "plan_type", "specialist_id", "related_policy_id"];
    const sets = [];
    const values = [];
    allowed.forEach((field) => {
      if (data[field] !== undefined) {
        sets.push(`${field} = ?`);
        values.push(data[field]);
      }
    });
    if (sets.length === 0) return f;
    sets.push("updated_at = ?");
    values.push(nowDateTime());
    values.push(id);
    this.db.prepare(`UPDATE followup_plans SET ${sets.join(", ")} WHERE id = ?`).run(...values);
    return this.getPlan(id);
  }

  deletePlan(id) {
    const f = this.getPlan(id);
    if (!f) throw new Error("跟进计划不存在");
    this.db.prepare("DELETE FROM followup_plans WHERE id = ?").run(id);
    return true;
  }

  createReminder(data) {
    const {
      specialist_id,
      ticket_id,
      claim_id,
      followup_id,
      reminder_type,
      title,
      content,
      priority,
      due_date,
    } = data;
    if (!reminder_type || !Object.values(REMINDER_TYPES).includes(reminder_type)) {
      throw new Error("无效的提醒类型");
    }
    if (!title || !String(title).trim()) throw new Error("提醒标题不能为空");
    const stmt = this.db.prepare(`
      INSERT INTO reminders (specialist_id, ticket_id, claim_id, followup_id, reminder_type, title, content, priority, status, due_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      specialist_id || null,
      ticket_id || null,
      claim_id || null,
      followup_id || null,
      reminder_type,
      title,
      content || null,
      priority || PRIORITY_LEVELS.NORMAL,
      REMINDER_STATUSES.UNREAD,
      due_date || null,
    );
    return this.getReminder(info.lastInsertRowid);
  }

  getReminder(id) {
    const r = this.db
      .prepare(
        `
      SELECT rm.*,
        s.name as specialist_name,
        t.ticket_no, t.title as ticket_title,
        pc.claim_no,
        fp.title as followup_title
      FROM reminders rm
      LEFT JOIN specialists s ON rm.specialist_id = s.id
      LEFT JOIN tickets t ON rm.ticket_id = t.id
      LEFT JOIN policy_claims pc ON rm.claim_id = pc.id
      LEFT JOIN followup_plans fp ON rm.followup_id = fp.id
      WHERE rm.id = ?
    `,
      )
      .get(id);
    return this._enrichReminder(r);
  }

  listReminders(filter = {}) {
    const where = [];
    const params = [];
    if (filter.specialist_id) { where.push("rm.specialist_id = ?"); params.push(filter.specialist_id); }
    if (filter.status) { where.push("rm.status = ?"); params.push(filter.status); }
    if (filter.reminder_type) { where.push("rm.reminder_type = ?"); params.push(filter.reminder_type); }
    if (filter.ticket_id) { where.push("rm.ticket_id = ?"); params.push(filter.ticket_id); }
    if (filter.keyword) {
      where.push("(rm.title LIKE ? OR rm.content LIKE ?)");
      const k = `%${filter.keyword}%`;
      params.push(k, k);
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    const limit = filter.limit ? `LIMIT ${parseInt(filter.limit)}` : "";
    const rows = this.db
      .prepare(
        `
      SELECT rm.*,
        s.name as specialist_name,
        t.ticket_no, t.title as ticket_title,
        pc.claim_no
      FROM reminders rm
      LEFT JOIN specialists s ON rm.specialist_id = s.id
      LEFT JOIN tickets t ON rm.ticket_id = t.id
      LEFT JOIN policy_claims pc ON rm.claim_id = pc.id
      ${whereSql}
      ORDER BY rm.created_at DESC
      ${limit}
    `,
      )
      .all(...params);
    return rows.map((r) => this._enrichReminder(r));
  }

  countReminders(filter = {}) {
    const where = [];
    const params = [];
    if (filter.specialist_id) { where.push("specialist_id = ?"); params.push(filter.specialist_id); }
    if (filter.status) { where.push("status = ?"); params.push(filter.status); }
    if (filter.reminder_type) { where.push("reminder_type = ?"); params.push(filter.reminder_type); }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    return this.db.prepare(`SELECT COUNT(*) as c FROM reminders ${whereSql}`).get(...params).c;
  }

  markReminderRead(id, specialist_id) {
    const r = this.db.prepare("SELECT * FROM reminders WHERE id = ?").get(id);
    if (!r) throw new Error("提醒不存在");
    this.db
      .prepare("UPDATE reminders SET status = ?, read_at = ? WHERE id = ?")
      .run(REMINDER_STATUSES.READ, nowDateTime(), id);
    return this.getReminder(id);
  }

  markReminderProcessed(id, specialist_id, processed_note) {
    const r = this.db.prepare("SELECT * FROM reminders WHERE id = ?").get(id);
    if (!r) throw new Error("提醒不存在");
    this.db
      .prepare("UPDATE reminders SET status = ?, processed_at = ?, processed_by = ?, processed_note = ? WHERE id = ?")
      .run(REMINDER_STATUSES.PROCESSED, nowDateTime(), specialist_id || null, processed_note || null, id);
    return this.getReminder(id);
  }

  batchMarkRead(specialist_id, ids) {
    if (!Array.isArray(ids) || ids.length === 0) throw new Error("请指定提醒ID列表");
    const placeholders = ids.map(() => "?").join(",");
    this.db
      .prepare(`UPDATE reminders SET status = ?, read_at = ? WHERE id IN (${placeholders}) AND specialist_id = ?`)
      .run(REMINDER_STATUSES.READ, nowDateTime(), ...ids, specialist_id);
    return this.countReminders({ specialist_id, status: REMINDER_STATUSES.UNREAD });
  }

  getSpecialistReminderSummary(specialist_id) {
    const total = this.countReminders({ specialist_id });
    const unread = this.countReminders({ specialist_id, status: REMINDER_STATUSES.UNREAD });
    const byType = {};
    Object.values(REMINDER_TYPES).forEach((t) => {
      byType[t] = {
        type: t,
        label: REMINDER_TYPE_LABELS[t] || t,
        unread: this.countReminders({ specialist_id, status: REMINDER_STATUSES.UNREAD, reminder_type: t }),
        total: this.countReminders({ specialist_id, reminder_type: t }),
      };
    });
    const urgent = this.db
      .prepare(
        `SELECT COUNT(*) as c FROM reminders WHERE specialist_id = ? AND status = ? AND priority = ?`,
      )
      .get(specialist_id, REMINDER_STATUSES.UNREAD, PRIORITY_LEVELS.URGENT).c;
    return {
      specialist_id,
      total,
      unread,
      urgent_unread: urgent || 0,
      by_type: byType,
      latest: this.listReminders({ specialist_id, limit: 10 }),
    };
  }

  getSpecialistWorkbench(specialist_id) {
    const ticketsByType = {};
    Object.values(TICKET_TYPES).forEach((type) => {
      const typeRows = this.db
        .prepare(
          `
        SELECT t.*,
          dw.name as worker_name, dw.phone as worker_phone
        FROM tickets t
        LEFT JOIN domestic_workers dw ON t.worker_id = dw.id
        WHERE (t.specialist_id = ? OR t.escalated_to = ?) AND t.type = ? AND t.status != 'closed'
        ORDER BY t.created_at DESC
      `,
        )
        .all(specialist_id, specialist_id, type);
      const enriched = typeRows.map((t) => {
        t.type_label = TICKET_TYPE_LABELS[t.type];
        t.status_label =
          t.status === "pending" ? "待受理" :
          t.status === "mediating" ? "调解中" :
          t.status === "mediated" ? "已调解" :
          t.status === "escalated" ? "已升级" : t.status;
        t.priority_label = PRIORITY_LABELS[t.priority] || t.priority;
        t.risk_label =
          t.risk_level === "extreme" ? "极高风险" :
          t.risk_level === "high" ? "高风险" :
          t.risk_level === "medium" ? "中风险" :
          t.risk_level === "low" ? "低风险" : t.risk_level;
        if (t.sla_deadline) {
          t.sla_status = calculateSLAStatus(t.created_at, t.sla_deadline, t.status, t.closed_at);
          t.sla_remaining_hours = calculateRemainingHours(t.sla_deadline);
          t.sla_remaining_human = formatHoursHuman(t.sla_remaining_hours);
        }
        return t;
      });
      const pending = enriched.filter((t) => ["pending", "mediating", "mediated", "escalated"].includes(t.status));
      const overdue = enriched.filter((t) => t.sla_status === "overdue");
      const slaWarning = enriched.filter((t) => t.sla_status === "warning");
      const critical = enriched.filter((t) => t.priority === PRIORITY_LEVELS.URGENT || t.risk_level === "extreme");
      ticketsByType[type] = {
        type,
        type_label: TICKET_TYPE_LABELS[type],
        total_open: pending.length,
        critical: critical.length,
        critical_count: critical.length,
        overdue: overdue.length,
        overdue_count: overdue.length,
        sla_warning: slaWarning.length,
        sla_warning_count: slaWarning.length,
        pending_count: enriched.filter((t) => t.status === "pending").length,
        mediating_count: enriched.filter((t) => t.status === "mediating").length,
        escalated_count: enriched.filter((t) => t.status === "escalated").length,
        list: enriched,
      };
    });

    const summary = {
      total_open_all: 0,
      total_critical: 0,
      total_overdue: 0,
      total_sla_warning: 0,
      total_pending: 0,
      total_mediating: 0,
      total_escalated: 0,
    };
    Object.values(ticketsByType).forEach((t) => {
      summary.total_open_all += t.total_open;
      summary.total_critical += t.critical_count;
      summary.total_overdue += t.overdue_count;
      summary.total_sla_warning += t.sla_warning_count;
      summary.total_pending += t.pending_count;
      summary.total_mediating += t.mediating_count;
      summary.total_escalated += t.escalated_count;
    });

    const pendingFollowups = this.listPlans({ specialist_id, limit: 50, order: "priority" })
      .filter((f) => f.status !== FOLLOWUP_STATUSES.COMPLETED && f.status !== FOLLOWUP_STATUSES.CANCELLED);

    const followupByType = {};
    Object.values(FOLLOWUP_TYPES).forEach((t) => {
      followupByType[t] = {
        type: t,
        label: FOLLOWUP_TYPE_LABELS[t],
        total: 0,
        overdue: 0,
        warning: 0,
      };
    });
    pendingFollowups.forEach((f) => {
      if (!followupByType[f.plan_type]) return;
      followupByType[f.plan_type].total++;
      if (f.overdue_status === "overdue") followupByType[f.plan_type].overdue++;
      if (f.overdue_status === "warning") followupByType[f.plan_type].warning++;
    });

    return {
      specialist_id,
      summary,
      tickets_by_type: ticketsByType,
      reminders: this.getSpecialistReminderSummary(specialist_id),
      followups: {
        total_pending: pendingFollowups.length,
        overdue_count: pendingFollowups.filter((f) => f.overdue_status === "overdue").length,
        warning_count: pendingFollowups.filter((f) => f.overdue_status === "warning").length,
        by_type: followupByType,
        list: pendingFollowups.slice(0, 20),
      },
    };
  }

  scanAndGenerateSlaReminders() {
    const rows = this.db
      .prepare(
        `
      SELECT t.*, s.name as specialist_name
      FROM tickets t
      LEFT JOIN specialists s ON t.specialist_id = s.id
      WHERE t.status != 'closed' AND t.sla_deadline IS NOT NULL AND t.specialist_id IS NOT NULL
    `,
      )
      .all();
    const created = [];
    rows.forEach((t) => {
      const slaStatus = calculateSLAStatus(t.created_at, t.sla_deadline, t.status, t.closed_at);
      const existing = this.db
        .prepare(
          `SELECT COUNT(*) as c FROM reminders WHERE ticket_id = ? AND reminder_type IN (?, ?) AND status != ?`,
        )
        .get(t.id, REMINDER_TYPES.SLA_WARNING, REMINDER_TYPES.SLA_OVERDUE, REMINDER_STATUSES.PROCESSED).c;
      if (existing > 0) return;
      if (slaStatus === "overdue") {
        created.push(
          this.createReminder({
            specialist_id: t.specialist_id,
            ticket_id: t.id,
            reminder_type: REMINDER_TYPES.SLA_OVERDUE,
            title: `【SLA逾期】工单${t.ticket_no}已超处理时限`,
            content: `工单「${t.title}」SLA截止时间已过，请立即处理。如情况复杂请及时申请升级。`,
            priority: t.risk_level === "extreme" ? PRIORITY_LEVELS.URGENT : PRIORITY_LEVELS.HIGH,
            due_date: t.sla_deadline,
          }),
        );
      } else if (slaStatus === "warning") {
        created.push(
          this.createReminder({
            specialist_id: t.specialist_id,
            ticket_id: t.id,
            reminder_type: REMINDER_TYPES.SLA_WARNING,
            title: `【SLA预警】工单${t.ticket_no}处理即将超时`,
            content: `工单「${t.title}」剩余处理时间不足24小时，请加快处理进度。`,
            priority: PRIORITY_LEVELS.HIGH,
            due_date: t.sla_deadline,
          }),
        );
      }
    });
    return created;
  }
}

module.exports = FollowupDAO;
