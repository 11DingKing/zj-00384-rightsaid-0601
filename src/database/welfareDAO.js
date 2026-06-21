const {
  getDb,
  CLAIM_STATUSES,
  CLAIM_BENEFIT_STATUSES,
  ELIGIBILITY_STATUS_LABELS,
  generateClaimNo,
  nowDateTime,
  checkDocumentsComplete,
} = require("./constants");

const {
  CLAIM_ACTION_TYPES,
  validateClaimAction,
  validateClaimSubmissionInput,
  validateClaimReviewInput,
  validateClaimStatusTransition,
  buildEligibilityCheckResult,
} = require("../services/eligibilityService");

class WelfareDAO {
  constructor() {
    this.db = getDb();
  }

  listPolicies(filter = {}) {
    const where = [];
    const params = [];
    if (filter.status) {
      where.push("status = ?");
      params.push(filter.status);
    }
    if (filter.category) {
      where.push("category = ?");
      params.push(filter.category);
    }
    if (filter.keyword) {
      where.push(
        "(policy_name LIKE ? OR description LIKE ? OR policy_code LIKE ?)",
      );
      const k = `%${filter.keyword}%`;
      params.push(k, k, k);
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    return this.db
      .prepare(
        `
      SELECT * FROM welfare_policies ${whereSql} ORDER BY category, created_at DESC
    `,
      )
      .all(...params);
  }

  getPolicy(id) {
    return this.db
      .prepare("SELECT * FROM welfare_policies WHERE id = ?")
      .get(id);
  }

  createPolicy(data) {
    const {
      policy_code,
      policy_name,
      category,
      description,
      eligibility,
      benefit_amount,
      benefit_period,
      required_documents,
    } = data;
    const stmt = this.db.prepare(`
      INSERT INTO welfare_policies (policy_code, policy_name, category, description, eligibility, benefit_amount, benefit_period, required_documents)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      policy_code,
      policy_name,
      category,
      description,
      eligibility,
      benefit_amount || null,
      benefit_period || null,
      required_documents || null,
    );
    return this.getPolicy(info.lastInsertRowid);
  }

  registerWorkerPolicy(worker_id, policy_id, notes = "") {
    const existing = this.db
      .prepare(
        `
      SELECT id FROM worker_policies WHERE worker_id = ? AND policy_id = ?
    `,
      )
      .get(worker_id, policy_id);
    if (existing) {
      return { id: existing.id, already_registered: true };
    }
    const stmt = this.db.prepare(`
      INSERT INTO worker_policies (worker_id, policy_id, register_date, notes)
      VALUES (?, ?, ?, ?)
    `);
    const info = stmt.run(
      worker_id,
      policy_id,
      nowDateTime().substring(0, 10),
      notes,
    );
    return this.getWorkerPolicy(info.lastInsertRowid);
  }

  batchRegisterPolicies(worker_id, policy_ids, notes_map = {}) {
    const results = [];
    const tx = this.db.transaction((ids) => {
      for (const pid of ids) {
        results.push(
          this.registerWorkerPolicy(worker_id, pid, notes_map[pid] || ""),
        );
      }
    });
    tx(policy_ids);
    return results;
  }

  getWorkerPolicy(id) {
    return this.db
      .prepare(
        `
      SELECT wp.*,
        wp.id as id,
        dw.name as worker_name, dw.id_card as worker_id_card, dw.phone as worker_phone,
        wp.policy_id,
        wp.worker_id,
        p.policy_code, p.policy_name, p.category, p.description, p.benefit_amount, p.benefit_period, p.eligibility
      FROM worker_policies wp
      LEFT JOIN domestic_workers dw ON wp.worker_id = dw.id
      LEFT JOIN welfare_policies p ON wp.policy_id = p.id
      WHERE wp.id = ?
    `,
      )
      .get(id);
  }

  listWorkerPolicies(filter = {}) {
    const where = [];
    const params = [];
    if (filter.worker_id) {
      where.push("wp.worker_id = ?");
      params.push(filter.worker_id);
    }
    if (filter.policy_id) {
      where.push("wp.policy_id = ?");
      params.push(filter.policy_id);
    }
    if (filter.category) {
      where.push("p.category = ?");
      params.push(filter.category);
    }
    if (filter.eligibility_status) {
      where.push("wp.eligibility_status = ?");
      params.push(filter.eligibility_status);
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    return this.db
      .prepare(
        `
      SELECT wp.*,
        dw.name as worker_name, dw.id_card as worker_id_card, dw.phone as worker_phone,
        p.policy_code, p.policy_name, p.category, p.benefit_amount, p.benefit_period
      FROM worker_policies wp
      LEFT JOIN domestic_workers dw ON wp.worker_id = dw.id
      LEFT JOIN welfare_policies p ON wp.policy_id = p.id
      ${whereSql}
      ORDER BY wp.register_date DESC
    `,
      )
      .all(...params);
  }

  listWorkersWithPolicyCounts() {
    const benefitPlaceholders = CLAIM_BENEFIT_STATUSES.map(() => "?").join(",");
    return this.db
      .prepare(
        `
      SELECT
        dw.id, dw.name, dw.phone, dw.work_type, dw.register_date, dw.status,
        COUNT(DISTINCT wp.policy_id) as policy_count,
        COUNT(DISTINCT CASE WHEN pc.status IN (${benefitPlaceholders}) THEN pc.id END) as approved_claim_count,
        SUM(CASE WHEN pc.status IN (${benefitPlaceholders}) THEN pc.approved_amount ELSE 0 END) as total_benefit
      FROM domestic_workers dw
      LEFT JOIN worker_policies wp ON dw.id = wp.worker_id
      LEFT JOIN policy_claims pc ON dw.id = pc.worker_id
      GROUP BY dw.id
      ORDER BY dw.register_date DESC
    `,
      )
      .all(...CLAIM_BENEFIT_STATUSES, ...CLAIM_BENEFIT_STATUSES);
  }

  getWorkerProtectionArchive(worker_id) {
    const worker = this.db
      .prepare("SELECT * FROM domestic_workers WHERE id = ?")
      .get(worker_id);
    if (!worker) return null;
    const registered = this.listWorkerPolicies({ worker_id }).map((r) => ({
      ...r,
      eligibility_status_label:
        ELIGIBILITY_STATUS_LABELS[r.eligibility_status] || r.eligibility_status,
    }));
    const claims = this.listClaims({ worker_id });
    return {
      worker: {
        id: worker.id,
        name: worker.name,
        id_card: worker.id_card,
        phone: worker.phone,
        work_type: worker.work_type,
        status: worker.status,
        register_date: worker.register_date,
      },
      registered_policy_count: registered.length,
      registered_policies: registered,
      claim_count: claims.length,
      claims,
    };
  }

  checkClaimEligibility(worker_id, policy_id, submitted_documents) {
    const worker = this.db
      .prepare("SELECT id, name, status FROM domestic_workers WHERE id = ?")
      .get(worker_id);
    const policy = this.db
      .prepare(
        "SELECT id, policy_code, policy_name, category, status, eligibility, required_documents FROM welfare_policies WHERE id = ?",
      )
      .get(policy_id);
    const workerPolicy = this.db
      .prepare(
        "SELECT id, eligibility_status, register_date FROM worker_policies WHERE worker_id = ? AND policy_id = ?",
      )
      .get(worker_id, policy_id);

    return buildEligibilityCheckResult({
      worker,
      policy,
      workerPolicy,
      submitted_documents,
    });
  }

  createClaim(data) {
    const { worker_id, policy_id, worker_policy_id, submitted_documents } =
      data;

    const inputCheck = validateClaimSubmissionInput({ worker_id, policy_id });
    if (!inputCheck.valid) {
      throw new Error(inputCheck.reasons.join("；"));
    }

    const check = this.checkClaimEligibility(
      worker_id,
      policy_id,
      submitted_documents,
    );
    if (!check.passed) {
      const err = new Error(
        check.reasons.join("；") || "申领资格或材料校验未通过",
      );
      err.eligibility = check;
      throw err;
    }
    const wpId =
      worker_policy_id || (check.worker_policy && check.worker_policy.id);
    const claim_no = generateClaimNo();
    const stmt = this.db.prepare(`
      INSERT INTO policy_claims (claim_no, worker_id, policy_id, worker_policy_id, application_date, status, submitted_documents)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      claim_no,
      worker_id,
      policy_id,
      wpId,
      nowDateTime().substring(0, 10),
      CLAIM_STATUSES.PENDING,
      submitted_documents || null,
    );
    return this.getClaim(info.lastInsertRowid);
  }

  getClaim(id) {
    const claim = this.db
      .prepare(
        `
      SELECT pc.*,
        dw.name as worker_name, dw.id_card as worker_id_card, dw.phone as worker_phone, dw.address as worker_address, dw.status as worker_status,
        p.policy_code, p.policy_name, p.category, p.benefit_amount as policy_benefit, p.benefit_period,
        p.eligibility as policy_eligibility, p.required_documents as required_documents,
        wp.eligibility_status as worker_policy_eligibility,
        s.name as reviewed_by_name
      FROM policy_claims pc
      LEFT JOIN domestic_workers dw ON pc.worker_id = dw.id
      LEFT JOIN welfare_policies p ON pc.policy_id = p.id
      LEFT JOIN worker_policies wp ON pc.worker_policy_id = wp.id
      LEFT JOIN specialists s ON pc.reviewed_by = s.id
      WHERE pc.id = ?
    `,
      )
      .get(id);
    if (!claim) return null;
    claim.materials_check = checkDocumentsComplete(
      claim.required_documents,
      claim.submitted_documents,
    );
    claim.worker_policy_eligibility_label =
      ELIGIBILITY_STATUS_LABELS[claim.worker_policy_eligibility] ||
      claim.worker_policy_eligibility ||
      null;
    return claim;
  }

  getClaimByNo(claim_no) {
    const r = this.db
      .prepare("SELECT id FROM policy_claims WHERE claim_no = ?")
      .get(claim_no);
    return r ? this.getClaim(r.id) : null;
  }

  listClaims(filter = {}) {
    const where = [];
    const params = [];
    if (filter.status) {
      where.push("pc.status = ?");
      params.push(filter.status);
    }
    if (filter.worker_id) {
      where.push("pc.worker_id = ?");
      params.push(filter.worker_id);
    }
    if (filter.policy_id) {
      where.push("pc.policy_id = ?");
      params.push(filter.policy_id);
    }
    if (filter.category) {
      where.push("p.category = ?");
      params.push(filter.category);
    }
    if (filter.keyword) {
      where.push(
        "(pc.claim_no LIKE ? OR dw.name LIKE ? OR p.policy_name LIKE ?)",
      );
      const k = `%${filter.keyword}%`;
      params.push(k, k, k);
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    return this.db
      .prepare(
        `
      SELECT pc.id, pc.claim_no, pc.worker_id, pc.policy_id, pc.application_date, pc.status,
        pc.review_date, pc.approved_amount, pc.payment_date,
        dw.name as worker_name,
        p.policy_code, p.policy_name, p.category,
        s.name as reviewed_by_name
      FROM policy_claims pc
      LEFT JOIN domestic_workers dw ON pc.worker_id = dw.id
      LEFT JOIN welfare_policies p ON pc.policy_id = p.id
      LEFT JOIN specialists s ON pc.reviewed_by = s.id
      ${whereSql}
      ORDER BY pc.application_date DESC
    `,
      )
      .all(...params);
  }

  reviewClaim(claim_id, data) {
    const { status, reviewed_by, review_remark, approved_amount } = data;
    const claim = this.getClaim(claim_id);
    if (!claim) throw new Error("申领不存在");

    const inputCheck = validateClaimReviewInput({
      status,
      reviewed_by,
      approved_amount,
    });
    if (!inputCheck.valid) {
      throw new Error(inputCheck.reasons.join("；"));
    }

    const actionCheck = validateClaimAction(CLAIM_ACTION_TYPES.REVIEW, claim);
    if (!actionCheck.allowed) {
      throw new Error(actionCheck.reasons[0] || "当前状态不允许审核");
    }

    const statusCheck = validateClaimStatusTransition(claim.status, status);
    if (!statusCheck.allowed) {
      throw new Error(statusCheck.reasons[0] || "审核状态流转不允许");
    }

    this.db
      .prepare(
        `
      UPDATE policy_claims SET status = ?, review_date = ?, reviewed_by = ?, review_remark = ?, approved_amount = ?, updated_at = ? WHERE id = ?
    `,
      )
      .run(
        status,
        nowDateTime(),
        reviewed_by,
        review_remark || null,
        approved_amount || null,
        nowDateTime(),
        claim_id,
      );
    return this.getClaim(claim_id);
  }

  markClaimPaid(claim_id, payment_voucher, operator_id) {
    const claim = this.getClaim(claim_id);
    if (!claim) throw new Error("申领不存在");

    const actionCheck = validateClaimAction(CLAIM_ACTION_TYPES.PAY, claim);
    if (!actionCheck.allowed) {
      throw new Error(actionCheck.reasons[0] || "仅已审核通过的申领可标记发放");
    }
    if (!operator_id) throw new Error("操作人ID必填");

    this.db
      .prepare(
        `
      UPDATE policy_claims SET status = ?, payment_date = ?, payment_voucher = ?, updated_at = ? WHERE id = ?
    `,
      )
      .run(
        CLAIM_STATUSES.PAID,
        nowDateTime().substring(0, 10),
        payment_voucher || null,
        nowDateTime(),
        claim_id,
      );
    return this.getClaim(claim_id);
  }

  countClaims(filter = {}) {
    const where = [];
    const params = [];
    if (filter.status) {
      where.push("status = ?");
      params.push(filter.status);
    }
    if (filter.worker_id) {
      where.push("worker_id = ?");
      params.push(filter.worker_id);
    }
    if (filter.policy_id) {
      where.push("policy_id = ?");
      params.push(filter.policy_id);
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    return this.db
      .prepare(`SELECT COUNT(*) as c FROM policy_claims ${whereSql}`)
      .get(...params).c;
  }

  sumApprovedAmount(filter = {}) {
    const where = [];
    const params = [];
    if (filter.status) {
      where.push("status = ?");
      params.push(filter.status);
    }
    if (filter.category) {
      where.push(
        "policy_id IN (SELECT id FROM welfare_policies WHERE category = ?)",
      );
      params.push(filter.category);
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    return (
      this.db
        .prepare(
          `SELECT COALESCE(SUM(approved_amount), 0) as s FROM policy_claims ${whereSql}`,
        )
        .get(...params).s || 0
    );
  }
}

module.exports = WelfareDAO;
