const { getDb, nowDateTime, TICKET_STATUS_LABELS } = require("./constants");

class WorkerDAO {
  constructor() {
    this.db = getDb();
  }

  list(filter = {}) {
    const where = [];
    const params = [];
    if (filter.status) {
      where.push("status = ?");
      params.push(filter.status);
    }
    if (filter.work_type) {
      where.push("work_type = ?");
      params.push(filter.work_type);
    }
    if (filter.keyword) {
      where.push("(name LIKE ? OR id_card LIKE ? OR phone LIKE ?)");
      const k = `%${filter.keyword}%`;
      params.push(k, k, k);
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    const limit = filter.limit ? `LIMIT ${parseInt(filter.limit)}` : "";
    return this.db
      .prepare(
        `
      SELECT * FROM domestic_workers ${whereSql} ORDER BY register_date DESC ${limit}
    `,
      )
      .all(...params);
  }

  get(id) {
    const worker = this.db
      .prepare("SELECT * FROM domestic_workers WHERE id = ?")
      .get(id);
    if (!worker) return null;
    worker.tickets = this.db
      .prepare(
        `
      SELECT id, ticket_no, type, title, status, created_at, closed_at FROM tickets WHERE worker_id = ? ORDER BY created_at DESC
    `,
      )
      .all(id)
      .map((t) => ({
        ...t,
        status_label: TICKET_STATUS_LABELS[t.status] || t.status,
      }));
    worker.ticket_count = worker.tickets.length;
    return worker;
  }

  getByIdCard(id_card) {
    const w = this.db
      .prepare("SELECT id FROM domestic_workers WHERE id_card = ?")
      .get(id_card);
    return w ? this.get(w.id) : null;
  }

  create(data) {
    const { name, id_card, phone, address, work_type, register_date } = data;
    const stmt = this.db.prepare(`
      INSERT INTO domestic_workers (name, id_card, phone, address, work_type, register_date)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      name,
      id_card,
      phone,
      address || null,
      work_type || null,
      register_date || nowDateTime().substring(0, 10),
    );
    return this.get(info.lastInsertRowid);
  }

  update(id, data) {
    const fields = [];
    const values = [];
    ["name", "id_card", "phone", "address", "work_type", "status"].forEach(
      (f) => {
        if (data[f] !== undefined && data[f] !== null) {
          fields.push(`${f} = ?`);
          values.push(data[f]);
        }
      },
    );
    if (!fields.length) return this.get(id);
    fields.push("updated_at = ?");
    values.push(nowDateTime(), id);
    this.db
      .prepare(`UPDATE domestic_workers SET ${fields.join(", ")} WHERE id = ?`)
      .run(...values);
    return this.get(id);
  }
}

class SpecialistDAO {
  constructor() {
    this.db = getDb();
  }

  list(filter = {}) {
    const where = [];
    const params = [];
    if (filter.specialty) {
      where.push("specialty = ?");
      params.push(filter.specialty);
    }
    if (filter.level) {
      where.push("level = ?");
      params.push(filter.level);
    }
    if (filter.keyword) {
      where.push("(name LIKE ? OR employee_id LIKE ? OR phone LIKE ?)");
      const k = `%${filter.keyword}%`;
      params.push(k, k, k);
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    return this.db
      .prepare(
        `
      SELECT s.*, sup.name as supervisor_name
      FROM specialists s
      LEFT JOIN specialists sup ON s.supervisor_id = sup.id
      ${whereSql}
      ORDER BY s.level, s.name
    `,
      )
      .all(...params);
  }

  get(id) {
    const s = this.db
      .prepare(
        `
      SELECT s.*, sup.name as supervisor_name
      FROM specialists s
      LEFT JOIN specialists sup ON s.supervisor_id = sup.id
      WHERE s.id = ?
    `,
      )
      .get(id);
    if (!s) return null;
    s.assigned_tickets = this.db
      .prepare(
        `
      SELECT id, ticket_no, type, title, status, created_at FROM tickets WHERE specialist_id = ? OR escalated_to = ? ORDER BY created_at DESC LIMIT 50
    `,
      )
      .all(id, id);
    s.subordinates = this.db
      .prepare(
        "SELECT id, name, employee_id, specialty, level FROM specialists WHERE supervisor_id = ? ORDER BY name",
      )
      .all(id);
    return s;
  }

  getByEmployeeId(employee_id) {
    const s = this.db
      .prepare("SELECT id FROM specialists WHERE employee_id = ?")
      .get(employee_id);
    return s ? this.get(s.id) : null;
  }

  create(data) {
    const { name, employee_id, phone, specialty, level, supervisor_id } = data;
    const stmt = this.db.prepare(`
      INSERT INTO specialists (name, employee_id, phone, specialty, level, supervisor_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      name,
      employee_id,
      phone,
      specialty,
      level || "junior",
      supervisor_id || null,
    );
    return this.get(info.lastInsertRowid);
  }

  update(id, data) {
    const fields = [];
    const values = [];
    [
      "name",
      "employee_id",
      "phone",
      "specialty",
      "level",
      "supervisor_id",
    ].forEach((f) => {
      if (data[f] !== undefined) {
        fields.push(`${f} = ?`);
        values.push(data[f]);
      }
    });
    if (!fields.length) return this.get(id);
    fields.push("updated_at = ?");
    values.push(nowDateTime(), id);
    this.db
      .prepare(`UPDATE specialists SET ${fields.join(", ")} WHERE id = ?`)
      .run(...values);
    return this.get(id);
  }

  listBySpecialty(specialty) {
    return this.db
      .prepare(
        `
      SELECT s.*,
        (SELECT COUNT(*) FROM tickets t WHERE t.specialist_id = s.id AND t.status NOT IN ('closed')) as open_count
      FROM specialists s
      WHERE s.specialty = ?
      ORDER BY open_count ASC, s.level DESC
    `,
      )
      .all(specialty);
  }
}

module.exports = { WorkerDAO, SpecialistDAO };
