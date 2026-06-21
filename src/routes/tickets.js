const express = require("express");
const TicketDAO = require("../database/ticketDAO");
const {
  TICKET_TYPES,
  TICKET_STATUSES,
  TICKET_TYPE_LABELS,
  TICKET_STATUS_LABELS,
  MEDIATION_RESULTS,
  MEDIATION_RESULT_LABELS,
  PRIORITY_LEVELS,
  PRIORITY_LABELS,
  RISK_LEVELS,
  RISK_LABELS,
  canTransitionStatus,
} = require("../database/constants");

const router = express.Router();
const ticketDAO = new TicketDAO();

function success(res, data = null, message = "ok") {
  res.json({ code: 0, message, data });
}

function fail(res, message = "error", code = 1, httpStatus = 400) {
  res.status(httpStatus).json({ code, message, data: null });
}

router.get("/meta", (req, res) => {
  success(res, {
    types: Object.values(TICKET_TYPES).map((k) => ({
      value: k,
      label: TICKET_TYPE_LABELS[k],
    })),
    statuses: Object.values(TICKET_STATUSES).map((k) => ({
      value: k,
      label: TICKET_STATUS_LABELS[k],
    })),
    type_labels: TICKET_TYPE_LABELS,
    status_labels: TICKET_STATUS_LABELS,
    mediation_results: Object.values(MEDIATION_RESULTS).map((k) => ({
      value: k,
      label: MEDIATION_RESULT_LABELS[k],
    })),
    mediation_result_labels: MEDIATION_RESULT_LABELS,
    priorities: Object.values(PRIORITY_LEVELS).map((k) => ({
      value: k,
      label: PRIORITY_LABELS[k],
    })),
    priority_labels: PRIORITY_LABELS,
    risk_levels: Object.values(RISK_LEVELS).map((k) => ({
      value: k,
      label: RISK_LABELS[k],
    })),
    risk_labels: RISK_LABELS,
  });
});

router.get("/", (req, res) => {
  try {
    const {
      page = 1,
      page_size = 20,
      status,
      type,
      worker_id,
      specialist_id,
      priority,
      risk_level,
      keyword,
      order,
    } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(page_size);
    const filter = {
      status,
      type,
      worker_id,
      specialist_id,
      priority,
      risk_level,
      keyword,
      order,
      limit: parseInt(page_size),
      offset,
    };
    const list = ticketDAO.listTickets(filter);
    const total = ticketDAO.countTickets({
      status,
      type,
      worker_id,
      specialist_id,
      priority,
      risk_level,
      keyword,
    });
    success(res, {
      list,
      total,
      page: parseInt(page),
      page_size: parseInt(page_size),
      total_pages: Math.ceil(total / parseInt(page_size)),
    });
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/worker/:worker_id/history", (req, res) => {
  try {
    const history = ticketDAO.getWorkerTicketHistory(req.params.worker_id);
    success(res, history);
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/:id", (req, res) => {
  try {
    const ticket = ticketDAO.getTicketById(req.params.id);
    if (!ticket) return fail(res, "工单不存在", 1, 404);
    ticket.communications = ticketDAO.listCommunications(ticket.id);
    ticket.logs = ticketDAO.listLogs(ticket.id);
    success(res, ticket);
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/no/:ticket_no", (req, res) => {
  try {
    const ticket = ticketDAO.getTicketByNo(req.params.ticket_no);
    if (!ticket) return fail(res, "工单不存在", 1, 404);
    ticket.communications = ticketDAO.listCommunications(ticket.id);
    ticket.logs = ticketDAO.listLogs(ticket.id);
    success(res, ticket);
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/", (req, res) => {
  try {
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
    } = req.body;
    if (!worker_id || !type || !title || !description) {
      return fail(res, "家政人员ID、诉求类型、标题、描述不能为空");
    }
    if (!Object.values(TICKET_TYPES).includes(type)) {
      return fail(res, "不支持的诉求类型");
    }
    if (priority && !Object.values(PRIORITY_LEVELS).includes(priority)) {
      return fail(res, "无效的优先级");
    }
    if (risk_level && !Object.values(RISK_LEVELS).includes(risk_level)) {
      return fail(res, "无效的风险等级");
    }
    const ticket = ticketDAO.createTicket({
      worker_id,
      type,
      title,
      description,
      client_name,
      client_phone,
      client_company,
      priority,
      risk_level,
      involved_amount: involved_amount
        ? parseFloat(involved_amount)
        : undefined,
      tags,
    });
    success(res, ticket, "工单创建成功，待受理分派");
  } catch (e) {
    fail(res, e.message);
  }
});

router.put("/:id", (req, res) => {
  try {
    const { operator_id, operator_name, ...fields } = req.body;
    if (!operator_id || !operator_name) return fail(res, "操作人信息缺失");
    const ticket = ticketDAO.updateTicketFields(
      req.params.id,
      fields,
      operator_id,
      operator_name,
    );
    success(res, ticket, "工单已更新");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/:id/auto-assign", (req, res) => {
  try {
    const ticket = ticketDAO.getTicketById(req.params.id);
    if (!ticket) return fail(res, "工单不存在", 1, 404);
    if (ticket.status !== TICKET_STATUSES.PENDING) {
      return fail(res, "仅待受理工单可分派");
    }
    const updated = ticketDAO.autoAssignSpecialist(ticket.id, ticket.type);
    if (!updated) return fail(res, "未找到对应专业的权益专员，请手动分派");
    success(res, updated, "已自动分派至合适的权益专员");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/:id/assign", (req, res) => {
  try {
    const { specialist_id, operator_id, operator_name } = req.body;
    if (!specialist_id) return fail(res, "专员ID不能为空");
    const ticket = ticketDAO.getTicketById(req.params.id);
    if (!ticket) return fail(res, "工单不存在", 1, 404);
    if (ticket.status !== TICKET_STATUSES.PENDING) {
      return fail(res, "仅待受理工单可分派");
    }
    const updated = ticketDAO.assignSpecialist(
      ticket.id,
      specialist_id,
      operator_id ? "specialist" : "system",
      operator_name || null,
    );
    success(res, updated, "分派成功");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/:id/mediate", (req, res) => {
  try {
    const { mediation_result, mediation_summary, operator_id, operator_name } =
      req.body;
    if (!mediation_result)
      return fail(res, "调解结论（mediation_result）不能为空");
    if (!Object.values(MEDIATION_RESULTS).includes(mediation_result))
      return fail(res, "无效的调解结论类型");
    if (!mediation_summary)
      return fail(res, "调解说明（mediation_summary）不能为空");
    if (!operator_id || !operator_name) return fail(res, "操作人信息缺失");
    const ticket = ticketDAO.mediateTicket(req.params.id, {
      mediation_result,
      mediation_summary,
      operator_id,
      operator_name,
    });
    success(res, ticket, "调解完成，结论已沉淀，状态已更新");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/:id/escalate", (req, res) => {
  try {
    const {
      escalated_to,
      escalated_reason,
      policy_reference,
      operator_id,
      operator_name,
    } = req.body;
    if (!escalated_reason) return fail(res, "升级原因不能为空");
    if (!operator_id || !operator_name) return fail(res, "操作人信息缺失");
    const ticket = ticketDAO.escalateTicket(req.params.id, {
      escalated_to,
      escalated_reason,
      policy_reference,
      operator_id,
      operator_name,
    });
    success(res, ticket, "已升级处理");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/:id/deescalate", (req, res) => {
  try {
    const { specialist_id, deescalate_reason, operator_id, operator_name } =
      req.body;
    if (!operator_id || !operator_name) return fail(res, "操作人信息缺失");
    const ticket = ticketDAO.deescalateTicket(req.params.id, {
      specialist_id,
      deescalate_reason,
      operator_id,
      operator_name,
    });
    success(res, ticket, "已降级处理，退回专员跟进");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/:id/close", (req, res) => {
  try {
    const { final_result, operator_id, operator_name } = req.body;
    if (!operator_id || !operator_name) return fail(res, "操作人信息缺失");
    const ticket = ticketDAO.closeTicket(req.params.id, {
      final_result,
      operator_id,
      operator_name,
    });
    success(res, ticket, "工单已办结");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/:id/reopen", (req, res) => {
  try {
    const { reason, operator_id, operator_name } = req.body;
    if (!operator_id || !operator_name) return fail(res, "操作人信息缺失");
    const ticket = ticketDAO.reopenTicket(
      req.params.id,
      operator_id,
      operator_name,
      reason,
    );
    success(res, ticket, "工单已重新启动");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/:id/status", (req, res) => {
  try {
    const { new_status, operator_type, operator_id, operator_name, remark } =
      req.body;
    if (!new_status) return fail(res, "目标状态不能为空");
    if (!operator_type || !operator_name) return fail(res, "操作人信息缺失");
    if (!Object.values(TICKET_STATUSES).includes(new_status)) {
      return fail(res, "无效的状态值");
    }
    const ticket = ticketDAO.transitionStatus(
      req.params.id,
      new_status,
      operator_type,
      operator_id,
      operator_id,
      remark || "",
    );
    success(res, ticket, "状态已更新");
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/:id/communications", (req, res) => {
  try {
    const list = ticketDAO.listCommunications(req.params.id);
    success(res, list);
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/:id/communications", (req, res) => {
  try {
    const {
      communicator_type,
      communicator_name,
      communicator_role,
      content,
      communication_type,
    } = req.body;
    if (!communicator_type || !communicator_name || !content) {
      return fail(res, "沟通人类型、名称、内容不能为空");
    }
    const comm = ticketDAO.addCommunication(req.params.id, {
      communicator_type,
      communicator_name,
      communicator_role,
      content,
      communication_type,
    });
    success(res, comm, "沟通记录已添加");
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/:id/logs", (req, res) => {
  try {
    const list = ticketDAO.listLogs(req.params.id);
    success(res, list);
  } catch (e) {
    fail(res, e.message);
  }
});

module.exports = router;
