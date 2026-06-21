const express = require("express");
const { WorkerDAO, SpecialistDAO } = require("../database/baseDAO");
const TicketDAO = require("../database/ticketDAO");
const MediationDAO = require("../database/mediationDAO");
const FollowupDAO = require("../database/followupDAO");
const WelfareDAO = require("../database/welfareDAO");
const { TICKET_TYPE_LABELS } = require("../database/constants");

const router = express.Router();
const workerDAO = new WorkerDAO();
const specialistDAO = new SpecialistDAO();
const ticketDAO = new TicketDAO();
const mediationDAO = new MediationDAO();
const followupDAO = new FollowupDAO();
const welfareDAO = new WelfareDAO();

function success(res, data = null, message = "ok") {
  res.json({ code: 0, message, data });
}
function fail(res, message = "error", code = 1, httpStatus = 400) {
  res.status(httpStatus).json({ code, message, data: null });
}

const LEVEL_LABELS = {
  junior: "初级专员",
  senior: "高级专员",
  director: "主任级",
};

router.get("/workers", (req, res) => {
  try {
    const { status, work_type, keyword, limit } = req.query;
    success(res, workerDAO.list({ status, work_type, keyword, limit }));
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/workers/:id", (req, res) => {
  try {
    const w = workerDAO.get(req.params.id);
    if (!w) return fail(res, "家政人员不存在", 1, 404);
    success(res, w);
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/workers/:id/full", (req, res) => {
  try {
    const workerId = req.params.id;
    const w = workerDAO.get(workerId);
    if (!w) return fail(res, "家政人员不存在", 1, 404);
    const ticketHistory = ticketDAO.getWorkerTicketHistory(workerId);
    const tickets = ticketDAO.listTickets({
      worker_id: workerId,
      order: "created_at",
      limit: 100,
    });
    const ticketIds = tickets.map((t) => t.id);
    let mediations = [];
    if (ticketIds.length) {
      mediations = mediationDAO
        .listRecords({})
        .filter((m) => ticketIds.includes(m.ticket_id))
        .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
    }
    const followups = followupDAO.listPlans({
      worker_id: workerId,
      order: "due_date",
      limit: 50,
    });
    const claims = welfareDAO.listClaims({ worker_id: workerId });
    const policies = welfareDAO.listWorkerPolicies(workerId);
    success(res, {
      profile: w,
      ticket_history: ticketHistory,
      tickets,
      mediations,
      followups,
      claims,
      policies,
      summary: {
        total_tickets: ticketHistory.total_tickets,
        open_tickets: ticketHistory.open_count,
        closed_tickets: ticketHistory.closed_count,
        escalated_tickets: ticketHistory.escalated_count,
        total_mediations: mediations.length,
        active_followups: followups.filter(
          (f) => f.status === "pending" || f.status === "in_progress",
        ).length,
        completed_followups: followups.filter((f) => f.status === "completed")
          .length,
        total_claims: claims.length,
        approved_claims: claims.filter(
          (c) => c.status === "approved" || c.status === "paid",
        ).length,
        total_involved_amount: ticketHistory.total_involved_amount,
      },
    });
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/workers/id-card/:id_card", (req, res) => {
  try {
    const w = workerDAO.getByIdCard(req.params.id_card);
    if (!w) return fail(res, "家政人员不存在", 1, 404);
    success(res, w);
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/workers", (req, res) => {
  try {
    const { name, id_card, phone, address, work_type, register_date } =
      req.body;
    if (!name || !id_card || !phone) return fail(res, "姓名、身份证、电话必填");
    const w = workerDAO.create({
      name,
      id_card,
      phone,
      address,
      work_type,
      register_date,
    });
    success(res, w, "登记成功");
  } catch (e) {
    fail(res, e.message);
  }
});

router.put("/workers/:id", (req, res) => {
  try {
    const { name, id_card, phone, address, work_type, status } = req.body;
    const w = workerDAO.update(req.params.id, {
      name,
      id_card,
      phone,
      address,
      work_type,
      status,
    });
    if (!w) return fail(res, "家政人员不存在", 1, 404);
    success(res, w, "更新成功");
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/specialists", (req, res) => {
  try {
    const { specialty, level, keyword } = req.query;
    const list = specialistDAO.list({ specialty, level, keyword });
    list.forEach((r) => {
      r.level_label = LEVEL_LABELS[r.level] || r.level;
      r.specialty_label = TICKET_TYPE_LABELS[r.specialty] || r.specialty;
    });
    success(res, list);
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/specialists/:id", (req, res) => {
  try {
    const s = specialistDAO.get(req.params.id);
    if (!s) return fail(res, "权益专员不存在", 1, 404);
    s.level_label = LEVEL_LABELS[s.level] || s.level;
    s.specialty_label = TICKET_TYPE_LABELS[s.specialty] || s.specialty;
    success(res, s);
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/specialists/emp/:employee_id", (req, res) => {
  try {
    const s = specialistDAO.getByEmployeeId(req.params.employee_id);
    if (!s) return fail(res, "权益专员不存在", 1, 404);
    s.level_label = LEVEL_LABELS[s.level] || s.level;
    s.specialty_label = TICKET_TYPE_LABELS[s.specialty] || s.specialty;
    success(res, s);
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/specialists/by-specialty/:specialty", (req, res) => {
  try {
    const list = specialistDAO.listBySpecialty(req.params.specialty);
    list.forEach((r) => {
      r.level_label = LEVEL_LABELS[r.level] || r.level;
      r.specialty_label = TICKET_TYPE_LABELS[r.specialty] || r.specialty;
    });
    success(res, list);
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/specialists", (req, res) => {
  try {
    const { name, employee_id, phone, specialty, level, supervisor_id } =
      req.body;
    if (!name || !employee_id || !phone || !specialty)
      return fail(res, "姓名、工号、电话、专长必填");
    const s = specialistDAO.create({
      name,
      employee_id,
      phone,
      specialty,
      level,
      supervisor_id,
    });
    success(res, s, "创建成功");
  } catch (e) {
    fail(res, e.message);
  }
});

router.put("/specialists/:id", (req, res) => {
  try {
    const data = {};
    [
      "name",
      "employee_id",
      "phone",
      "specialty",
      "level",
      "supervisor_id",
    ].forEach((f) => {
      if (req.body[f] !== undefined) data[f] = req.body[f];
    });
    const s = specialistDAO.update(req.params.id, data);
    if (!s) return fail(res, "权益专员不存在", 1, 404);
    success(res, s, "更新成功");
  } catch (e) {
    fail(res, e.message);
  }
});

module.exports = router;
