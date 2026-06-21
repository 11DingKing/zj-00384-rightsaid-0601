const express = require("express");
const FollowupDAO = require("../database/followupDAO");
const {
  FOLLOWUP_TYPES,
  FOLLOWUP_TYPE_LABELS,
  FOLLOWUP_STATUSES,
  FOLLOWUP_STATUS_LABELS,
  REMINDER_TYPES,
  REMINDER_TYPE_LABELS,
  REMINDER_STATUSES,
  REMINDER_STATUS_LABELS,
  PRIORITY_LEVELS,
  PRIORITY_LABELS,
} = require("../database/constants");

const router = express.Router();
const followupDAO = new FollowupDAO();

function success(res, data = null, message = "ok") {
  res.json({ code: 0, message, data });
}
function fail(res, message = "error", code = 1, httpStatus = 400) {
  res.status(httpStatus).json({ code, message, data: null });
}

router.get("/meta", (req, res) => {
  success(res, {
    followup_types: Object.entries(FOLLOWUP_TYPES).map(([k, v]) => ({
      value: v,
      label: FOLLOWUP_TYPE_LABELS[v],
      key: k,
    })),
    followup_type_labels: FOLLOWUP_TYPE_LABELS,
    followup_statuses: Object.entries(FOLLOWUP_STATUSES).map(([k, v]) => ({
      value: v,
      label: FOLLOWUP_STATUS_LABELS[v],
      key: k,
    })),
    followup_status_labels: FOLLOWUP_STATUS_LABELS,
    reminder_types: Object.entries(REMINDER_TYPES).map(([k, v]) => ({
      value: v,
      label: REMINDER_TYPE_LABELS[v],
      key: k,
    })),
    reminder_type_labels: REMINDER_TYPE_LABELS,
    reminder_statuses: Object.entries(REMINDER_STATUSES).map(([k, v]) => ({
      value: v,
      label: REMINDER_STATUS_LABELS[v],
      key: k,
    })),
    reminder_status_labels: REMINDER_STATUS_LABELS,
    priorities: Object.entries(PRIORITY_LEVELS).map(([k, v]) => ({
      value: v,
      label: PRIORITY_LABELS[v],
      key: k,
    })),
    priority_labels: PRIORITY_LABELS,
  });
});

router.get("/plans", (req, res) => {
  try {
    const {
      ticket_id,
      claim_id,
      worker_id,
      specialist_id,
      plan_type,
      status,
      priority,
      category,
      keyword,
      overdue,
      order,
      page,
      page_size,
    } = req.query;
    const filter = {
      ticket_id,
      claim_id,
      worker_id,
      specialist_id,
      plan_type,
      status,
      priority,
      category,
      keyword,
      overdue,
      order,
      limit: page_size ? parseInt(page_size) : 20,
      offset: page ? (parseInt(page) - 1) * parseInt(page_size || 20) : 0,
    };
    const list = followupDAO.listPlans(filter);
    const total = followupDAO.countPlans({
      ticket_id,
      claim_id,
      worker_id,
      specialist_id,
      plan_type,
      status,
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

router.get("/plans/:id", (req, res) => {
  try {
    const f = followupDAO.getPlan(req.params.id);
    if (!f) return fail(res, "跟进计划不存在", 1, 404);
    success(res, f);
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/plans", (req, res) => {
  try {
    const data = req.body;
    if (!data.worker_id) return fail(res, "家政人员ID（worker_id）不能为空");
    if (!data.plan_type) return fail(res, "跟进类型（plan_type）不能为空");
    if (!data.title) return fail(res, "跟进标题（title）不能为空");
    if (!data.due_date) return fail(res, "截止日期（due_date）不能为空");
    const f = followupDAO.createPlan(data);
    success(res, f, "跟进计划已创建");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/plans/generate/ticket/:ticket_id", (req, res) => {
  try {
    const { operator_id, operator_name } = req.body;
    const list = followupDAO.generatePlansForTicket(
      req.params.ticket_id,
      operator_id,
      operator_name,
    );
    success(
      res,
      { count: list.length, list },
      `已为工单生成${list.length}条跟进计划`,
    );
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/plans/generate/claim/:claim_id", (req, res) => {
  try {
    const { operator_id, operator_name } = req.body;
    const list = followupDAO.generatePlanForClaim(
      req.params.claim_id,
      operator_id,
      operator_name,
    );
    success(
      res,
      { count: list.length, list },
      `已为申领生成${list.length}条跟进计划`,
    );
  } catch (e) {
    fail(res, e.message);
  }
});

router.put("/plans/:id", (req, res) => {
  try {
    const f = followupDAO.updatePlan(req.params.id, req.body);
    success(res, f, "跟进计划已更新");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/plans/:id/status", (req, res) => {
  try {
    const { status, operator_id, result, note } = req.body;
    if (!status) return fail(res, "状态（status）不能为空");
    const f = followupDAO.updatePlanStatus(
      req.params.id,
      status,
      operator_id,
      result,
      note,
    );
    success(res, f, `状态已更新为${FOLLOWUP_STATUS_LABELS[status] || status}`);
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/plans/:id/complete", (req, res) => {
  try {
    const { operator_id, result } = req.body;
    const f = followupDAO.updatePlanStatus(
      req.params.id,
      FOLLOWUP_STATUSES.COMPLETED,
      operator_id,
      result,
    );
    success(res, f, "跟进已标记完成");
  } catch (e) {
    fail(res, e.message);
  }
});

router.delete("/plans/:id", (req, res) => {
  try {
    followupDAO.deletePlan(req.params.id);
    success(res, true, "跟进计划已删除");
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/reminders", (req, res) => {
  try {
    const { specialist_id, status, reminder_type, ticket_id, keyword, limit } =
      req.query;
    const list = followupDAO.listReminders({
      specialist_id,
      status,
      reminder_type,
      ticket_id,
      keyword,
      limit: limit ? parseInt(limit) : undefined,
    });
    const total = followupDAO.countReminders({
      specialist_id,
      status,
      reminder_type,
    });
    success(res, { list, total });
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/reminders/summary/:specialist_id", (req, res) => {
  try {
    const summary = followupDAO.getSpecialistReminderSummary(
      req.params.specialist_id,
    );
    success(res, summary);
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/reminders/:id", (req, res) => {
  try {
    const r = followupDAO.getReminder(req.params.id);
    if (!r) return fail(res, "提醒不存在", 1, 404);
    success(res, r);
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/reminders", (req, res) => {
  try {
    const data = req.body;
    if (!data.reminder_type)
      return fail(res, "提醒类型（reminder_type）不能为空");
    if (!data.title) return fail(res, "提醒标题（title）不能为空");
    const r = followupDAO.createReminder(data);
    success(res, r, "提醒已创建");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/reminders/:id/read", (req, res) => {
  try {
    const { specialist_id } = req.body;
    const r = followupDAO.markReminderRead(req.params.id, specialist_id);
    success(res, r, "已标记已读");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/reminders/:id/processed", (req, res) => {
  try {
    const { specialist_id, processed_note } = req.body;
    const r = followupDAO.markReminderProcessed(
      req.params.id,
      specialist_id,
      processed_note,
    );
    success(res, r, "已标记处理");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/reminders/batch-read", (req, res) => {
  try {
    const { specialist_id, ids } = req.body;
    if (!specialist_id) return fail(res, "专员ID不能为空");
    const remaining = followupDAO.batchMarkRead(specialist_id, ids || []);
    success(res, { remaining_unread: remaining }, "已批量标记已读");
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/workbench/:specialist_id", (req, res) => {
  try {
    const wb = followupDAO.getSpecialistWorkbench(req.params.specialist_id);
    success(res, wb);
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/sla-scan", (req, res) => {
  try {
    const list = followupDAO.scanAndGenerateSlaReminders();
    success(res, { count: list.length, list }, `已生成${list.length}条SLA提醒`);
  } catch (e) {
    fail(res, e.message);
  }
});

module.exports = router;
