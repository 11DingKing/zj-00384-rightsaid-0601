const express = require("express");
const MediationDAO = require("../database/mediationDAO");
const {
  PARTICIPANT_TYPES,
  PARTICIPANT_TYPE_LABELS,
  ATTITUDE_TYPES,
  ATTITUDE_LABELS,
} = require("../database/constants");

const router = express.Router();
const mediationDAO = new MediationDAO();

function success(res, data = null, message = "ok") {
  res.json({ code: 0, message, data });
}
function fail(res, message = "error", code = 1, httpStatus = 400) {
  res.status(httpStatus).json({ code, message, data: null });
}

router.get("/meta", (req, res) => {
  success(res, {
    participant_types: Object.entries(PARTICIPANT_TYPES).map(([k, v]) => ({
      value: v,
      label: PARTICIPANT_TYPE_LABELS[v],
      key: k,
    })),
    participant_type_labels: PARTICIPANT_TYPE_LABELS,
    attitude_types: Object.entries(ATTITUDE_TYPES).map(([k, v]) => ({
      value: v,
      label: ATTITUDE_LABELS[v],
      key: k,
    })),
    attitude_labels: ATTITUDE_LABELS,
  });
});

router.get("/", (req, res) => {
  try {
    const {
      ticket_id,
      mediator_id,
      worker_id,
      type,
      keyword,
      page,
      page_size,
    } = req.query;
    const filter = {
      ticket_id,
      mediator_id,
      worker_id,
      type,
      keyword,
      limit: page_size ? parseInt(page_size) : 20,
      offset: page ? (parseInt(page) - 1) * parseInt(page_size || 20) : 0,
    };
    const list = mediationDAO.listRecords(filter);
    const total = mediationDAO.countRecords({
      ticket_id,
      mediator_id,
      worker_id,
    });
    success(res, {
      list,
      total,
      page: parseInt(page) || 1,
      page_size: parseInt(page_size) || 20,
      total_pages: Math.ceil(total / (parseInt(page_size) || 20)),
    });
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/ticket/:ticket_id", (req, res) => {
  try {
    const list = mediationDAO.listRecordsByTicket(req.params.ticket_id);
    const summary = mediationDAO.getMediationSummary(req.params.ticket_id);
    success(res, { list, summary });
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/ticket/:ticket_id/summary", (req, res) => {
  try {
    const summary = mediationDAO.getMediationSummary(req.params.ticket_id);
    success(res, summary);
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/:id", (req, res) => {
  try {
    const r = mediationDAO.getRecord(req.params.id);
    if (!r) return fail(res, "调解记录不存在", 1, 404);
    success(res, r);
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/", (req, res) => {
  try {
    const data = req.body;
    if (!data.ticket_id) return fail(res, "工单ID（ticket_id）不能为空");
    if (!data.summary) return fail(res, "调解纪要（summary）不能为空");
    if (data.participants && !Array.isArray(data.participants)) {
      return fail(res, "participants 必须是数组");
    }
    const record = mediationDAO.createRecord(data);
    success(res, record, "调解记录已创建");
  } catch (e) {
    fail(res, e.message);
  }
});

router.put("/:id", (req, res) => {
  try {
    const r = mediationDAO.updateRecord(req.params.id, req.body);
    success(res, r, "调解记录已更新");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/:id/participants", (req, res) => {
  try {
    const p = mediationDAO.addParticipant(req.params.id, req.body);
    success(res, p, "参与方已添加");
  } catch (e) {
    fail(res, e.message);
  }
});

router.put("/participants/:id", (req, res) => {
  try {
    const p = mediationDAO.updateParticipant(req.params.id, req.body);
    success(res, p, "参与方已更新");
  } catch (e) {
    fail(res, e.message);
  }
});

router.delete("/participants/:id", (req, res) => {
  try {
    mediationDAO.removeParticipant(req.params.id);
    success(res, true, "参与方已移除");
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/:id/participants", (req, res) => {
  try {
    const list = mediationDAO.listParticipants(req.params.id);
    success(res, list);
  } catch (e) {
    fail(res, e.message);
  }
});

module.exports = router;
