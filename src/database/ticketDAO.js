const {
  getDb,
  TICKET_TYPES,
  TICKET_STATUSES,
  TICKET_STATUS_LABELS,
  TICKET_TYPE_LABELS,
  MEDIATION_RESULT_LABELS,
  SPECIALTY_MAP,
  SPECIALIST_LEVELS,
  PRIORITY_LEVELS,
  PRIORITY_LABELS,
  RISK_LEVELS,
  RISK_LABELS,
  generateTicketNo,
  nowDateTime,
  calculateSLADeadline,
  calculateSLAStatus,
  calculateRemainingHours,
  formatHoursHuman,
  calculatePriorityScore,
  autoCalculateRiskLevel,
  autoCalculatePriority,
} = require("./constants");

const {
  TICKET_ACTION_TYPES,
  validateStatusTransition,
  getStatusTimestampField,
  validateAction,
  validateMediationResult,
  getTargetStatusForAction,
} = require("../services/ticketStatusService");

class TicketDAO {
  constructor() {
    this.db = getDb();
  }

  createTicket(data) {
    const {
      worker_id,
      type,
      title,
      description,
      client_name,
      client_phone,
      client_company,
      priority,
      risk_level,
      involved_amount,
      tags,
    } = data;
    const ticket_no = generateTicketNo();
    const autoRisk =
      risk_level || autoCalculateRiskLevel(type, title, description);
    const autoPriority = priority || autoCalculatePriority(type, autoRisk);
    const created_at = nowDateTime();
    const sla_deadline = calculateSLADeadline(created_at, type, autoPriority);
    const stmt = this.db.prepare(`
      INSERT INTO tickets (ticket_no, worker_id, type, title, description, status, client_name, client_phone, client_company, priority, risk_level, sla_deadline, involved_amount, tags)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      ticket_no,
      worker_id,
      type,
      title,
      description,
      TICKET_STATUSES.PENDING,
      client_name || null,
      client_phone || null,
      client_company || null,
      autoPriority,
      autoRisk,
      sla_deadline,
      involved_amount || 0,
      tags || null,
    );
    const ticketId = info.lastInsertRowid;
    const worker = this.db
      .prepare("SELECT name FROM domestic_workers WHERE id = ?")
      .get(worker_id);
    this.addLog(
      ticketId,
      TICKET_ACTION_TYPES.CREATE,
      null,
      TICKET_STATUSES.PENDING,
      "worker",
      worker_id,
      worker ? worker.name : "家政人员",
      `提交诉求工单（优先级：${PRIORITY_LABELS[autoPriority]}，风险：${RISK_LABELS[autoRisk]}）`,
    );
    return this.getTicketById(ticketId);
  }

  getTicketById(id) {
    const ticket = this.db
      .prepare(
        `
      SELECT t.*,
        dw.name as worker_name, dw.phone as worker_phone, dw.id_card as worker_id_card,
        s.name as specialist_name, s.employee_id as specialist_emp_id, s.phone as specialist_phone, s.level as specialist_level,
        es.name as escalated_to_name
      FROM tickets t
      LEFT JOIN domestic_workers dw ON t.worker_id = dw.id
      LEFT JOIN specialists s ON t.specialist_id = s.id
      LEFT JOIN specialists es ON t.escalated_to = es.id
      WHERE t.id = ?
    `,
      )
      .get(id);
    if (!ticket) return null;
    ticket.type_label = TICKET_TYPE_LABELS[ticket.type] || ticket.type;
    ticket.status_label = TICKET_STATUS_LABELS[ticket.status] || ticket.status;
    ticket.priority_label = PRIORITY_LABELS[ticket.priority] || ticket.priority;
    ticket.risk_label = RISK_LABELS[ticket.risk_level] || ticket.risk_level;
    if (ticket.sla_deadline) {
      ticket.sla_status = calculateSLAStatus(
        ticket.created_at,
        ticket.sla_deadline,
        ticket.status,
        ticket.closed_at,
      );
      ticket.sla_remaining_hours = calculateRemainingHours(ticket.sla_deadline);
      ticket.sla_remaining_human = formatHoursHuman(ticket.sla_remaining_hours);
    }
    ticket.priority_score = calculatePriorityScore(ticket);
    return ticket;
  }

  getTicketByNo(ticket_no) {
    const t = this.db
      .prepare("SELECT id FROM tickets WHERE ticket_no = ?")
      .get(ticket_no);
    return t ? this.getTicketById(t.id) : null;
  }

  listTickets(filter = {}) {
    const where = [];
    const params = [];
    if (filter.status) {
      where.push("t.status = ?");
      params.push(filter.status);
    }
    if (filter.type) {
      where.push("t.type = ?");
      params.push(filter.type);
    }
    if (filter.worker_id) {
      where.push("t.worker_id = ?");
      params.push(filter.worker_id);
    }
    if (filter.specialist_id) {
      where.push("(t.specialist_id = ? OR t.escalated_to = ?)");
      params.push(filter.specialist_id, filter.specialist_id);
    }
    if (filter.priority) {
      where.push("t.priority = ?");
      params.push(filter.priority);
    }
    if (filter.risk_level) {
      where.push("t.risk_level = ?");
      params.push(filter.risk_level);
    }
    if (filter.keyword) {
      where.push(
        "(t.title LIKE ? OR t.ticket_no LIKE ? OR t.description LIKE ? OR dw.name LIKE ?)",
      );
      const k = `%${filter.keyword}%`;
      params.push(k, k, k, k);
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    let orderSql;
    if (filter.order === "priority") {
      orderSql = `ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, t.created_at DESC`;
    } else if (filter.order === "risk") {
      orderSql = `ORDER BY CASE t.risk_level WHEN 'extreme' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, t.created_at DESC`;
    } else if (filter.order === "sla") {
      orderSql = `ORDER BY t.sla_deadline ASC, t.created_at DESC`;
    } else if (filter.order === "status") {
      orderSql = "ORDER BY t.created_at DESC, t.status";
    } else {
      orderSql = "ORDER BY t.created_at DESC";
    }
    const limit = filter.limit ? `LIMIT ${parseInt(filter.limit)}` : "";
    const offset = filter.offset ? `OFFSET ${parseInt(filter.offset)}` : "";
    const sql = `
      SELECT t.id, t.ticket_no, t.worker_id, t.type, t.title, t.status, t.specialist_id,
        t.created_at, t.accepted_at, t.closed_at, t.escalated_at, t.mediated_at,
        t.priority, t.risk_level, t.sla_deadline, t.involved_amount, t.tags,
        dw.name as worker_name,
        s.name as specialist_name,
        t.client_name
      FROM tickets t
      LEFT JOIN domestic_workers dw ON t.worker_id = dw.id
      LEFT JOIN specialists s ON t.specialist_id = s.id
      ${whereSql}
      ${orderSql}
      ${limit} ${offset}
    `;
    const rows = this.db.prepare(sql).all(...params);
    rows.forEach((r) => {
      r.type_label = TICKET_TYPE_LABELS[r.type] || r.type;
      r.status_label = TICKET_STATUS_LABELS[r.status] || r.status;
      r.priority_label = PRIORITY_LABELS[r.priority] || r.priority;
      r.risk_label = RISK_LABELS[r.risk_level] || r.risk_level;
      if (r.sla_deadline) {
        r.sla_status = calculateSLAStatus(
          r.created_at,
          r.sla_deadline,
          r.status,
          r.closed_at,
        );
        r.sla_remaining_hours = calculateRemainingHours(r.sla_deadline);
        r.sla_remaining_human = formatHoursHuman(r.sla_remaining_hours);
      }
      r.priority_score = calculatePriorityScore(r);
    });
    return rows;
  }

  countTickets(filter = {}) {
    const where = [];
    const params = [];
    if (filter.status) {
      where.push("status = ?");
      params.push(filter.status);
    }
    if (filter.type) {
      where.push("type = ?");
      params.push(filter.type);
    }
    if (filter.worker_id) {
      where.push("worker_id = ?");
      params.push(filter.worker_id);
    }
    if (filter.specialist_id) {
      where.push("(specialist_id = ? OR escalated_to = ?)");
      params.push(filter.specialist_id, filter.specialist_id);
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    return this.db
      .prepare(`SELECT COUNT(*) as c FROM tickets ${whereSql}`)
      .get(...params).c;
  }

  autoAssignSpecialist(ticket_id, type) {
    const specialties = SPECIALTY_MAP[type] || [type];
    const placeholders = specialties.map(() => "?").join(",");
    const specialist = this.db
      .prepare(
        `
      SELECT s.*,
        (SELECT COUNT(*) FROM tickets t WHERE t.specialist_id = s.id AND t.status NOT IN ('closed')) as open_count
      FROM specialists s
      WHERE s.specialty IN (${placeholders}) AND s.level != ?
      ORDER BY open_count ASC, s.level DESC
      LIMIT 1
    `,
      )
      .get(...specialties, SPECIALIST_LEVELS.DIRECTOR);
    if (!specialist) return null;
    return this.assignSpecialist(ticket_id, specialist.id, "system");
  }

  assignSpecialist(
    ticket_id,
    specialist_id,
    operator = "system",
    operator_name = null,
  ) {
    const ticket = this.getTicketById(ticket_id);
    if (!ticket) throw new Error("工单不存在");

    const actionCheck = validateAction(TICKET_ACTION_TYPES.ACCEPT, ticket);
    if (!actionCheck.allowed) {
      throw new Error(actionCheck.reasons[0] || "无法受理分派");
    }

    const specialist = this.db
      .prepare("SELECT * FROM specialists WHERE id = ?")
      .get(specialist_id);
    if (!specialist) throw new Error("专员不存在");
    const prevStatus = ticket.status;
    const newStatus = getTargetStatusForAction(TICKET_ACTION_TYPES.ACCEPT);
    this.db
      .prepare(
        `
      UPDATE tickets SET specialist_id = ?, status = ?, accepted_at = ?, updated_at = ? WHERE id = ?
    `,
      )
      .run(specialist_id, newStatus, nowDateTime(), nowDateTime(), ticket_id);
    this.addLog(
      ticket_id,
      TICKET_ACTION_TYPES.ACCEPT,
      prevStatus,
      newStatus,
      operator,
      ticket.worker_id,
      operator_name ||
        (operator === "system" ? "系统分派" : ticket.worker_name),
      `分派至${specialist.name}（${TICKET_TYPE_LABELS[ticket.type]}专员）受理`,
    );
    return this.getTicketById(ticket_id);
  }

  transitionStatus(
    ticket_id,
    new_status,
    operator_type,
    operator_id,
    operator_name,
    remark = "",
  ) {
    const ticket = this.getTicketById(ticket_id);
    if (!ticket) throw new Error("工单不存在");
    if (new_status === TICKET_STATUSES.CLOSED) {
      throw new Error(
        "办结请使用专用接口（POST /:id/close），需沉淀处理结论后办结",
      );
    }
    const transitionCheck = validateStatusTransition(ticket.status, new_status);
    if (!transitionCheck.allowed) {
      throw new Error(transitionCheck.reasons[0] || "状态流转不允许");
    }
    const updates = { status: new_status, updated_at: nowDateTime() };
    const tsField = getStatusTimestampField(new_status);
    if (tsField) updates[tsField] = nowDateTime();
    const sets = Object.keys(updates)
      .map((k) => `${k} = ?`)
      .join(", ");
    const values = Object.values(updates);
    values.push(ticket_id);
    this.db.prepare(`UPDATE tickets SET ${sets} WHERE id = ?`).run(...values);
    this.addLog(
      ticket_id,
      TICKET_ACTION_TYPES.STATUS_CHANGE,
      ticket.status,
      new_status,
      operator_type,
      operator_id,
      operator_name,
      remark,
    );
    return this.getTicketById(ticket_id);
  }

  mediateTicket(ticket_id, data) {
    const { mediation_result, mediation_summary, operator_id, operator_name } =
      data;
    const ticket = this.getTicketById(ticket_id);
    if (!ticket) throw new Error("工单不存在");

    const actionCheck = validateAction(TICKET_ACTION_TYPES.MEDIATE, ticket);
    if (!actionCheck.allowed) {
      throw new Error(actionCheck.reasons[0] || "当前状态不允许调解");
    }

    const resultCheck = validateMediationResult(mediation_result);
    if (!resultCheck.valid) {
      throw new Error(resultCheck.reasons[0] || "调解结论校验失败");
    }
    if (!mediation_summary || !String(mediation_summary).trim()) {
      throw new Error("调解说明（mediation_summary）不能为空");
    }
    if (!operator_id || !operator_name) throw new Error("操作人信息缺失");

    const newStatus = getTargetStatusForAction(TICKET_ACTION_TYPES.MEDIATE);
    this.db
      .prepare(
        `
      UPDATE tickets SET mediation_result = ?, mediation_summary = ?, status = ?, mediated_at = ?, updated_at = ? WHERE id = ?
    `,
      )
      .run(
        mediation_result,
        mediation_summary,
        newStatus,
        nowDateTime(),
        nowDateTime(),
        ticket_id,
      );
    this.addLog(
      ticket_id,
      TICKET_ACTION_TYPES.MEDIATE,
      ticket.status,
      newStatus,
      "specialist",
      operator_id,
      operator_name,
      `调解结论：${MEDIATION_RESULT_LABELS[mediation_result] || mediation_result}；${mediation_summary}`,
    );
    return this.getTicketById(ticket_id);
  }

  escalateTicket(ticket_id, data) {
    const {
      escalated_to,
      escalated_reason,
      policy_reference,
      operator_id,
      operator_name,
    } = data;
    const ticket = this.getTicketById(ticket_id);
    if (!ticket) throw new Error("工单不存在");

    const actionCheck = validateAction(TICKET_ACTION_TYPES.ESCALATE, ticket);
    if (!actionCheck.allowed) {
      throw new Error(actionCheck.reasons[0] || "当前状态不允许升级");
    }
    if (!escalated_reason) throw new Error("升级原因不能为空");
    if (!operator_id || !operator_name) throw new Error("操作人信息缺失");

    const target =
      escalated_to ||
      this.db
        .prepare("SELECT id FROM specialists WHERE level = 'director' LIMIT 1")
        .get()?.id;
    if (!target) throw new Error("未找到上级专员");

    const newStatus = getTargetStatusForAction(TICKET_ACTION_TYPES.ESCALATE);
    this.db
      .prepare(
        `
      UPDATE tickets SET status = ?, escalated_to = ?, escalated_reason = ?, policy_reference = ?, escalated_at = ?, updated_at = ? WHERE id = ?
    `,
      )
      .run(
        newStatus,
        target,
        escalated_reason,
        policy_reference || null,
        nowDateTime(),
        nowDateTime(),
        ticket_id,
      );
    this.addLog(
      ticket_id,
      TICKET_ACTION_TYPES.ESCALATE,
      ticket.status,
      newStatus,
      "specialist",
      operator_id,
      operator_name,
      `升级处理：${escalated_reason || ""}` +
        (policy_reference ? `，对接政策：${policy_reference}` : ""),
    );
    return this.getTicketById(ticket_id);
  }

  deescalateTicket(ticket_id, data) {
    const { specialist_id, deescalate_reason, operator_id, operator_name } =
      data;
    const ticket = this.getTicketById(ticket_id);
    if (!ticket) throw new Error("工单不存在");

    const actionCheck = validateAction(TICKET_ACTION_TYPES.DEESCALATE, ticket);
    if (!actionCheck.allowed) {
      throw new Error(actionCheck.reasons[0] || "仅已升级工单可降级");
    }
    if (!operator_id || !operator_name) throw new Error("操作人信息缺失");

    const targetSpecialist = specialist_id || ticket.specialist_id;
    if (!targetSpecialist) {
      throw new Error("需指定降级后的负责专员");
    }
    const specialist = this.db
      .prepare("SELECT name FROM specialists WHERE id = ?")
      .get(targetSpecialist);

    const newStatus = getTargetStatusForAction(TICKET_ACTION_TYPES.DEESCALATE);
    this.db
      .prepare(
        `
      UPDATE tickets SET status = ?, specialist_id = ?, updated_at = ? WHERE id = ?
    `,
      )
      .run(newStatus, targetSpecialist, nowDateTime(), ticket_id);
    this.addLog(
      ticket_id,
      TICKET_ACTION_TYPES.DEESCALATE,
      ticket.status,
      newStatus,
      "specialist",
      operator_id,
      operator_name,
      `降级处理：${deescalate_reason || "主任处理完毕，退回专员跟进"}` +
        (specialist ? `，转至${specialist.name}继续跟进` : ""),
    );
    return this.getTicketById(ticket_id);
  }

  closeTicket(ticket_id, data) {
    const { final_result, operator_id, operator_name } = data;
    const ticket = this.getTicketById(ticket_id);
    if (!ticket) throw new Error("工单不存在");

    const actionCheck = validateAction(TICKET_ACTION_TYPES.CLOSE, ticket);
    if (!actionCheck.allowed) {
      throw new Error(actionCheck.reasons[0] || "无法办结工单");
    }
    if (!final_result || !String(final_result).trim()) {
      throw new Error("办结必须填写处理结论（final_result）");
    }
    if (!operator_id || !operator_name) throw new Error("操作人信息缺失");

    const prevStatus = ticket.status;
    const newStatus = getTargetStatusForAction(TICKET_ACTION_TYPES.CLOSE);
    this.db
      .prepare(
        `
      UPDATE tickets SET status = ?, final_result = ?, closed_at = ?, updated_at = ? WHERE id = ?
    `,
      )
      .run(newStatus, final_result, nowDateTime(), nowDateTime(), ticket_id);
    this.addLog(
      ticket_id,
      TICKET_ACTION_TYPES.CLOSE,
      prevStatus,
      newStatus,
      "specialist",
      operator_id,
      operator_name,
      final_result || "工单办结",
    );
    return this.getTicketById(ticket_id);
  }

  reopenTicket(ticket_id, operator_id, operator_name, reason = "") {
    const ticket = this.getTicketById(ticket_id);
    if (!ticket) throw new Error("工单不存在");

    const actionCheck = validateAction(TICKET_ACTION_TYPES.REOPEN, ticket);
    if (!actionCheck.allowed) {
      throw new Error(actionCheck.reasons[0] || "仅已办结工单可重新启动");
    }

    const newStatus = getTargetStatusForAction(TICKET_ACTION_TYPES.REOPEN);
    this.db
      .prepare(
        `
      UPDATE tickets SET status = ?, updated_at = ? WHERE id = ?
    `,
      )
      .run(newStatus, nowDateTime(), ticket_id);
    this.addLog(
      ticket_id,
      TICKET_ACTION_TYPES.REOPEN,
      TICKET_STATUSES.CLOSED,
      newStatus,
      "specialist",
      operator_id,
      operator_name,
      reason || "重新启动工单",
    );
    return this.getTicketById(ticket_id);
  }

  addCommunication(ticket_id, data) {
    const {
      communicator_type,
      communicator_name,
      communicator_role,
      content,
      communication_type = "text",
    } = data;
    const stmt = this.db.prepare(`
      INSERT INTO communications (ticket_id, communicator_type, communicator_name, communicator_role, content, communication_type)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      ticket_id,
      communicator_type,
      communicator_name,
      communicator_role || null,
      content,
      communication_type,
    );
    return this.db
      .prepare("SELECT * FROM communications WHERE id = ?")
      .get(info.lastInsertRowid);
  }

  listCommunications(ticket_id) {
    return this.db
      .prepare(
        `
      SELECT * FROM communications WHERE ticket_id = ? ORDER BY created_at ASC
    `,
      )
      .all(ticket_id);
  }

  addLog(
    ticket_id,
    action,
    previous_status,
    new_status,
    operator_type,
    operator_id,
    operator_name,
    remark = "",
  ) {
    const stmt = this.db.prepare(`
      INSERT INTO ticket_logs (ticket_id, action, previous_status, new_status, operator_type, operator_id, operator_name, remark)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      ticket_id,
      action,
      previous_status,
      new_status,
      operator_type,
      operator_id || null,
      operator_name,
      remark,
    );
  }

  listLogs(ticket_id) {
    const rows = this.db
      .prepare(
        `
      SELECT * FROM ticket_logs WHERE ticket_id = ? ORDER BY created_at ASC
    `,
      )
      .all(ticket_id);
    rows.forEach((r) => {
      if (r.previous_status)
        r.previous_status_label =
          TICKET_STATUS_LABELS[r.previous_status] || r.previous_status;
      if (r.new_status)
        r.new_status_label = TICKET_STATUS_LABELS[r.new_status] || r.new_status;
    });
    return rows;
  }

  updateTicketFields(ticket_id, data, operator_id, operator_name) {
    const ticket = this.getTicketById(ticket_id);
    if (!ticket) throw new Error("工单不存在");
    const allowed = [
      "priority",
      "risk_level",
      "involved_amount",
      "tags",
      "title",
      "description",
      "client_name",
      "client_phone",
      "client_company",
      "policy_reference",
    ];
    const sets = [];
    const values = [];
    const changes = [];
    allowed.forEach((f) => {
      if (data[f] !== undefined) {
        const oldVal = ticket[f];
        const newVal = data[f];
        if (String(oldVal) !== String(newVal)) {
          sets.push(`${f} = ?`);
          values.push(newVal);
          const labelMap = {
            priority: "优先级",
            risk_level: "风险等级",
            involved_amount: "涉及金额",
            tags: "标签",
            title: "标题",
            description: "描述",
            client_name: "客户名称",
            client_phone: "客户电话",
            client_company: "客户公司",
            policy_reference: "对接政策",
          };
          const oldLabel =
            f === "priority"
              ? PRIORITY_LABELS[oldVal] || oldVal
              : f === "risk_level"
                ? RISK_LABELS[oldVal] || oldVal
                : oldVal;
          const newLabel =
            f === "priority"
              ? PRIORITY_LABELS[newVal] || newVal
              : f === "risk_level"
                ? RISK_LABELS[newVal] || newVal
                : newVal;
          changes.push(`${labelMap[f] || f}: ${oldLabel} → ${newLabel}`);
        }
      }
    });
    if (data.priority && !sets.includes("sla_deadline = ?")) {
      const newSla = calculateSLADeadline(
        ticket.created_at,
        ticket.type,
        data.priority,
      );
      if (newSla !== ticket.sla_deadline) {
        sets.push("sla_deadline = ?");
        values.push(newSla);
        changes.push(`SLA截止日期调整为: ${newSla}`);
      }
    }
    if (sets.length === 0) return ticket;
    sets.push("updated_at = ?");
    values.push(nowDateTime());
    values.push(ticket_id);
    this.db
      .prepare(`UPDATE tickets SET ${sets.join(", ")} WHERE id = ?`)
      .run(...values);
    if (changes.length > 0 && (operator_id || operator_name)) {
      this.addLog(
        ticket_id,
        TICKET_ACTION_TYPES.UPDATE,
        ticket.status,
        ticket.status,
        "specialist",
        operator_id || null,
        operator_name || "权益专员",
        changes.join("；"),
      );
    }
    return this.getTicketById(ticket_id);
  }

  getWorkerTicketHistory(worker_id) {
    const tickets = this.listTickets({
      worker_id,
      order: "created_at",
      limit: 100,
    });
    const closed = tickets.filter((t) => t.status === TICKET_STATUSES.CLOSED);
    const escalated = tickets.filter(
      (t) => t.status === TICKET_STATUSES.ESCALATED || t.escalated_at,
    );
    const byType = {};
    Object.values(TICKET_TYPES).forEach((type) => {
      byType[type] = {
        type,
        label: TICKET_TYPE_LABELS[type],
        total: 0,
        open: 0,
        closed: 0,
        escalated: 0,
      };
    });
    tickets.forEach((t) => {
      if (!byType[t.type]) return;
      byType[t.type].total++;
      if (t.status === TICKET_STATUSES.CLOSED) byType[t.type].closed++;
      else byType[t.type].open++;
      if (t.escalated_at) byType[t.type].escalated++;
    });
    return {
      worker_id,
      total_tickets: tickets.length,
      open_count: tickets.filter((t) => t.status !== TICKET_STATUSES.CLOSED)
        .length,
      closed_count: closed.length,
      escalated_count: escalated.length,
      total_involved_amount: tickets.reduce(
        (s, t) => s + (t.involved_amount || 0),
        0,
      ),
      by_type: byType,
      latest_tickets: tickets.slice(0, 10),
      all_tickets: tickets,
    };
  }
}

module.exports = TicketDAO;
