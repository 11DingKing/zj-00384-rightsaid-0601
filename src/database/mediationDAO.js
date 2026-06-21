const {
  getDb,
  PARTICIPANT_TYPES,
  PARTICIPANT_TYPE_LABELS,
  ATTITUDE_TYPES,
  ATTITUDE_LABELS,
  TICKET_TYPE_LABELS,
  TICKET_STATUS_LABELS,
  nowDateTime,
} = require("./constants");

class MediationDAO {
  constructor() {
    this.db = getDb();
  }

  _enrichRecord(r) {
    if (!r) return null;
    return r;
  }

  _enrichParticipant(p) {
    if (!p) return null;
    p.participant_type_label = PARTICIPANT_TYPE_LABELS[p.participant_type] || p.participant_type;
    p.attitude_label = ATTITUDE_LABELS[p.attitude] || p.attitude || "未记录";
    return p;
  }

  createRecord(data) {
    const {
      ticket_id,
      round_no,
      mediation_date,
      mediator_id,
      mediator_name,
      summary,
      next_action,
      next_deadline,
      location,
      duration_minutes,
      operator_id,
      operator_name,
      participants = [],
    } = data;
    if (!ticket_id) throw new Error("工单ID不能为空");
    if (!summary || !String(summary).trim()) throw new Error("调解纪要（summary）不能为空");
    const actualDate = mediation_date || nowDateTime();
    const ticket = this.db.prepare("SELECT id, ticket_no FROM tickets WHERE id = ?").get(ticket_id);
    if (!ticket) throw new Error("工单不存在");
    const existingMax = this.db
      .prepare("SELECT COALESCE(MAX(round_no), 0) as m FROM mediation_records WHERE ticket_id = ?")
      .get(ticket_id).m;
    const actualRound = round_no || existingMax + 1;
    const stmt = this.db.prepare(`
      INSERT INTO mediation_records (ticket_id, round_no, mediation_date, mediator_id, mediator_name, summary, next_action, next_deadline, location, duration_minutes, operator_id, operator_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      ticket_id,
      actualRound,
      actualDate,
      mediator_id || null,
      mediator_name || null,
      summary,
      next_action || null,
      next_deadline || null,
      location || null,
      duration_minutes || 0,
      operator_id || null,
      operator_name || null,
    );
    const recordId = info.lastInsertRowid;
    const pstmt = this.db.prepare(`
      INSERT INTO mediation_participants (mediation_record_id, participant_type, participant_name, participant_role, attitude, demands, concessions, signature)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    participants.forEach((p) => {
      if (!p.participant_type || !p.participant_name) return;
      if (!Object.values(PARTICIPANT_TYPES).includes(p.participant_type)) return;
      if (p.attitude && !Object.values(ATTITUDE_TYPES).includes(p.attitude)) return;
      pstmt.run(
        recordId,
        p.participant_type,
        p.participant_name,
        p.participant_role || null,
        p.attitude || null,
        p.demands || null,
        p.concessions || null,
        p.signature ? 1 : 0,
      );
    });
    const tLogStmt = this.db.prepare(`
      INSERT INTO ticket_logs (ticket_id, action, previous_status, new_status, operator_type, operator_id, operator_name, remark)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    tLogStmt.run(
      ticket_id,
      "mediate_record",
      null,
      null,
      "specialist",
      operator_id || null,
      operator_name || "权益专员",
      `第${actualRound}轮调解纪要已记录；下一步：${next_action || "无"}`,
    );
    return this.getRecord(recordId);
  }

  getRecord(id) {
    const r = this.db
      .prepare(
        `
      SELECT mr.*,
        t.ticket_no, t.type as ticket_type, t.title as ticket_title, t.status as ticket_status,
        t.worker_id, dw.name as worker_name,
        s.name as mediator_specialist_name, s.employee_id as mediator_emp_id
      FROM mediation_records mr
      LEFT JOIN tickets t ON mr.ticket_id = t.id
      LEFT JOIN domestic_workers dw ON t.worker_id = dw.id
      LEFT JOIN specialists s ON mr.mediator_id = s.id
      WHERE mr.id = ?
    `,
      )
      .get(id);
    if (!r) return null;
    r.ticket_type_label = TICKET_TYPE_LABELS[r.ticket_type] || r.ticket_type;
    r.ticket_status_label = TICKET_STATUS_LABELS[r.ticket_status] || r.ticket_status;
    r.participants = this.listParticipants(id);
    return this._enrichRecord(r);
  }

  listRecordsByTicket(ticket_id) {
    const rows = this.db
      .prepare(
        `
      SELECT mr.*,
        s.name as mediator_specialist_name
      FROM mediation_records mr
      LEFT JOIN specialists s ON mr.mediator_id = s.id
      WHERE mr.ticket_id = ?
      ORDER BY mr.round_no ASC, mr.mediation_date ASC
    `,
      )
      .all(ticket_id);
    rows.forEach((r) => {
      r.participants = this.listParticipants(r.id);
    });
    return rows;
  }

  listRecords(filter = {}) {
    const where = [];
    const params = [];
    if (filter.ticket_id) {
      where.push("mr.ticket_id = ?");
      params.push(filter.ticket_id);
    }
    if (filter.mediator_id) {
      where.push("mr.mediator_id = ?");
      params.push(filter.mediator_id);
    }
    if (filter.worker_id) {
      where.push("t.worker_id = ?");
      params.push(filter.worker_id);
    }
    if (filter.type) {
      where.push("t.type = ?");
      params.push(filter.type);
    }
    if (filter.keyword) {
      where.push("(mr.summary LIKE ? OR t.title LIKE ? OR t.ticket_no LIKE ? OR dw.name LIKE ?)");
      const k = `%${filter.keyword}%`;
      params.push(k, k, k, k);
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    const limit = filter.limit ? `LIMIT ${parseInt(filter.limit)}` : "";
    const offset = filter.offset ? `OFFSET ${parseInt(filter.offset)}` : "";
    const rows = this.db
      .prepare(
        `
      SELECT mr.*,
        t.ticket_no, t.type as ticket_type, t.title as ticket_title, t.status as ticket_status,
        dw.name as worker_name,
        s.name as mediator_specialist_name
      FROM mediation_records mr
      LEFT JOIN tickets t ON mr.ticket_id = t.id
      LEFT JOIN domestic_workers dw ON t.worker_id = dw.id
      LEFT JOIN specialists s ON mr.mediator_id = s.id
      ${whereSql}
      ORDER BY mr.mediation_date DESC
      ${limit} ${offset}
    `,
      )
      .all(...params);
    rows.forEach((r) => {
      r.ticket_type_label = TICKET_TYPE_LABELS[r.ticket_type] || r.ticket_type;
      r.ticket_status_label = TICKET_STATUS_LABELS[r.ticket_status] || r.ticket_status;
      r.participants = this.listParticipants(r.id);
    });
    return rows;
  }

  countRecords(filter = {}) {
    const where = [];
    const params = [];
    if (filter.ticket_id) {
      where.push("ticket_id = ?");
      params.push(filter.ticket_id);
    }
    if (filter.mediator_id) {
      where.push("mediator_id = ?");
      params.push(filter.mediator_id);
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    return this.db
      .prepare(`SELECT COUNT(*) as c FROM mediation_records ${whereSql}`)
      .get(...params).c;
  }

  updateRecord(id, data) {
    const r = this.getRecord(id);
    if (!r) throw new Error("调解记录不存在");
    const allowed = [
      "mediation_date",
      "summary",
      "next_action",
      "next_deadline",
      "location",
      "duration_minutes",
      "mediator_id",
      "mediator_name",
    ];
    const sets = [];
    const values = [];
    allowed.forEach((f) => {
      if (data[f] !== undefined) {
        sets.push(`${f} = ?`);
        values.push(data[f]);
      }
    });
    if (sets.length === 0) return r;
    sets.push("updated_at = ?");
    values.push(nowDateTime());
    values.push(id);
    this.db.prepare(`UPDATE mediation_records SET ${sets.join(", ")} WHERE id = ?`).run(...values);
    return this.getRecord(id);
  }

  addParticipant(record_id, data) {
    const r = this.getRecord(record_id);
    if (!r) throw new Error("调解记录不存在");
    const {
      participant_type,
      participant_name,
      participant_role,
      attitude,
      demands,
      concessions,
      signature,
    } = data;
    if (!participant_type || !participant_name) throw new Error("参与方类型和名称不能为空");
    if (!Object.values(PARTICIPANT_TYPES).includes(participant_type)) throw new Error("无效的参与方类型");
    if (attitude && !Object.values(ATTITUDE_TYPES).includes(attitude)) throw new Error("无效的态度类型");
    const stmt = this.db.prepare(`
      INSERT INTO mediation_participants (mediation_record_id, participant_type, participant_name, participant_role, attitude, demands, concessions, signature)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      record_id,
      participant_type,
      participant_name,
      participant_role || null,
      attitude || null,
      demands || null,
      concessions || null,
      signature ? 1 : 0,
    );
    return this.getParticipant(info.lastInsertRowid);
  }

  updateParticipant(id, data) {
    const p = this.db.prepare("SELECT * FROM mediation_participants WHERE id = ?").get(id);
    if (!p) throw new Error("参与方记录不存在");
    const allowed = ["participant_role", "attitude", "demands", "concessions", "signature", "participant_name"];
    const sets = [];
    const values = [];
    allowed.forEach((f) => {
      if (data[f] !== undefined) {
        sets.push(`${f} = ?`);
        if (f === "signature") values.push(data[f] ? 1 : 0);
        else values.push(data[f]);
      }
    });
    if (sets.length === 0) return this.getParticipant(id);
    values.push(id);
    this.db.prepare(`UPDATE mediation_participants SET ${sets.join(", ")} WHERE id = ?`).run(...values);
    return this.getParticipant(id);
  }

  removeParticipant(id) {
    const p = this.db.prepare("SELECT * FROM mediation_participants WHERE id = ?").get(id);
    if (!p) throw new Error("参与方记录不存在");
    this.db.prepare("DELETE FROM mediation_participants WHERE id = ?").run(id);
    return true;
  }

  getParticipant(id) {
    const p = this.db.prepare("SELECT * FROM mediation_participants WHERE id = ?").get(id);
    return this._enrichParticipant(p);
  }

  listParticipants(record_id) {
    return this.db
      .prepare("SELECT * FROM mediation_participants WHERE mediation_record_id = ? ORDER BY id ASC")
      .all(record_id)
      .map((p) => this._enrichParticipant(p));
  }

  getMediationSummary(ticket_id) {
    const records = this.listRecordsByTicket(ticket_id);
    const total_rounds = records.length;
    const last_record = records.length ? records[records.length - 1] : null;
    const first_record = records.length ? records[0] : null;
    const participants_map = {};
    records.forEach((r) => {
      r.participants.forEach((p) => {
        const key = `${p.participant_type}_${p.participant_name}`;
        if (!participants_map[key]) {
          participants_map[key] = {
            participant_type: p.participant_type,
            participant_type_label: p.participant_type_label,
            participant_name: p.participant_name,
            latest_attitude: p.attitude,
            latest_attitude_label: p.attitude_label,
            round_count: 0,
          };
        }
        participants_map[key].round_count++;
        if (p.attitude) {
          participants_map[key].latest_attitude = p.attitude;
          participants_map[key].latest_attitude_label = p.attitude_label;
        }
      });
    });
    const all_participants = Object.values(participants_map);
    let resistant_count = 0;
    all_participants.forEach((p) => {
      if (["resistant", "unavailable"].includes(p.latest_attitude)) resistant_count++;
    });
    return {
      ticket_id,
      total_rounds,
      total_participants: all_participants.length,
      resistant_count,
      first_mediation_date: first_record?.mediation_date,
      last_mediation_date: last_record?.mediation_date,
      next_action: last_record?.next_action,
      next_deadline: last_record?.next_deadline,
      all_participants,
      records,
    };
  }
}

module.exports = MediationDAO;
