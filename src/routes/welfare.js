const express = require("express");
const WelfareDAO = require("../database/welfareDAO");
const FollowupDAO = require("../database/followupDAO");
const { CLAIM_STATUSES } = require("../database/constants");

const router = express.Router();
const welfareDAO = new WelfareDAO();
const followupDAO = new FollowupDAO();

function success(res, data = null, message = "ok") {
  res.json({ code: 0, message, data });
}
function fail(res, message = "error", code = 1, httpStatus = 400) {
  res.status(httpStatus).json({ code, message, data: null });
}

const CATEGORY_LABELS = {
  insurance: "保险类",
  subsidy: "补贴类",
  welfare: "帮扶救助类",
};

router.get("/meta", (req, res) => {
  success(res, {
    categories: ["insurance", "subsidy", "welfare"].map((v) => ({
      value: v,
      label: CATEGORY_LABELS[v],
    })),
    category_labels: CATEGORY_LABELS,
    claim_statuses: Object.entries({
      pending: "待受理",
      reviewing: "审核中",
      approved: "已通过",
      rejected: "已驳回",
      paid: "已发放",
    }).map(([v, l]) => ({ value: v, label: l })),
  });
});

router.get("/policies", (req, res) => {
  try {
    const { status, category, keyword } = req.query;
    success(res, welfareDAO.listPolicies({ status, category, keyword }));
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/policies/:id", (req, res) => {
  try {
    const p = welfareDAO.getPolicy(req.params.id);
    if (!p) return fail(res, "政策不存在", 1, 404);
    p.category_label = CATEGORY_LABELS[p.category] || p.category;
    success(res, p);
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/policies", (req, res) => {
  try {
    const {
      policy_code,
      policy_name,
      category,
      description,
      eligibility,
      benefit_amount,
      benefit_period,
      required_documents,
    } = req.body;
    if (
      !policy_code ||
      !policy_name ||
      !category ||
      !description ||
      !eligibility
    ) {
      return fail(res, "政策编码、名称、类别、描述、申领条件必填");
    }
    if (!["insurance", "subsidy", "welfare"].includes(category)) {
      return fail(res, "无效的政策类别");
    }
    const p = welfareDAO.createPolicy({
      policy_code,
      policy_name,
      category,
      description,
      eligibility,
      benefit_amount,
      benefit_period,
      required_documents,
    });
    success(res, p, "政策创建成功");
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/worker-policies", (req, res) => {
  try {
    const { worker_id, policy_id, category, eligibility_status } = req.query;
    const list = welfareDAO.listWorkerPolicies({
      worker_id,
      policy_id,
      category,
      eligibility_status,
    });
    list.forEach((r) => {
      r.category_label = CATEGORY_LABELS[r.category] || r.category;
    });
    success(res, list);
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/workers/coverage", (req, res) => {
  try {
    const list = welfareDAO.listWorkersWithPolicyCounts();
    success(res, list);
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/workers/:id/protection-archive", (req, res) => {
  try {
    const archive = welfareDAO.getWorkerProtectionArchive(req.params.id);
    if (!archive) return fail(res, "家政人员不存在", 1, 404);
    archive.registered_policies.forEach((r) => {
      r.category_label = CATEGORY_LABELS[r.category] || r.category;
    });
    archive.claims.forEach((r) => {
      r.category_label = CATEGORY_LABELS[r.category] || r.category;
    });
    success(res, archive);
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/worker-policies/register", (req, res) => {
  try {
    const { worker_id, policy_id, policy_ids, notes, notes_map } = req.body;
    if (!worker_id || (!policy_id && !policy_ids))
      return fail(res, "家政人员ID和政策ID必填");
    if (policy_ids && Array.isArray(policy_ids)) {
      const results = welfareDAO.batchRegisterPolicies(
        worker_id,
        policy_ids,
        notes_map || {},
      );
      success(
        res,
        results,
        `已登记${results.filter((r) => !r.already_registered).length}项政策`,
      );
    } else {
      const r = welfareDAO.registerWorkerPolicy(
        worker_id,
        policy_id,
        notes || "",
      );
      success(res, r, r.already_registered ? "该政策已登记过" : "登记成功");
    }
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/claims", (req, res) => {
  try {
    const { status, worker_id, policy_id, category, keyword } = req.query;
    const list = welfareDAO.listClaims({
      status,
      worker_id,
      policy_id,
      category,
      keyword,
    });
    list.forEach((r) => {
      r.category_label = CATEGORY_LABELS[r.category] || r.category;
    });
    success(res, list);
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/claims/eligibility", (req, res) => {
  try {
    const { worker_id, policy_id, submitted_documents } = req.query;
    if (!worker_id || !policy_id) return fail(res, "家政人员ID和政策ID必填");
    const check = welfareDAO.checkClaimEligibility(
      worker_id,
      policy_id,
      submitted_documents,
    );
    success(res, check);
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/claims/:id", (req, res) => {
  try {
    const c = welfareDAO.getClaim(req.params.id);
    if (!c) return fail(res, "申领不存在", 1, 404);
    c.category_label = CATEGORY_LABELS[c.category] || c.category;
    success(res, c);
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/claims/no/:claim_no", (req, res) => {
  try {
    const c = welfareDAO.getClaimByNo(req.params.claim_no);
    if (!c) return fail(res, "申领不存在", 1, 404);
    c.category_label = CATEGORY_LABELS[c.category] || c.category;
    success(res, c);
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/claims", (req, res) => {
  try {
    const {
      worker_id,
      policy_id,
      worker_policy_id,
      submitted_documents,
      operator_id,
      operator_name,
    } = req.body;
    if (!worker_id || !policy_id) return fail(res, "家政人员ID和政策ID必填");
    const check = welfareDAO.checkClaimEligibility(
      worker_id,
      policy_id,
      submitted_documents,
    );
    if (!check.passed) {
      return fail(res, check.reasons.join("；") || "申领资格或材料校验未通过");
    }
    const c = welfareDAO.createClaim({
      worker_id,
      policy_id,
      worker_policy_id,
      submitted_documents,
    });
    let autoPlans = [];
    try {
      autoPlans = followupDAO.generatePlanForClaim(
        c.id,
        operator_id,
        operator_name,
      );
    } catch (e) {
      console.warn("自动生成跟进计划失败:", e.message);
    }
    success(res, { claim: c, auto_followups: autoPlans }, "申领提交成功");
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/claims/:id/review", (req, res) => {
  try {
    const {
      status,
      reviewed_by,
      review_remark,
      approved_amount,
      operator_id,
      operator_name,
    } = req.body;
    if (!status || !reviewed_by) return fail(res, "审核状态和审核人必填");
    if (!["reviewing", "approved", "rejected"].includes(status))
      return fail(res, "无效的审核状态");
    if (status === "approved" && (!approved_amount || approved_amount <= 0)) {
      return fail(res, "通过审核必须填写批准金额");
    }
    const c = welfareDAO.reviewClaim(req.params.id, {
      status,
      reviewed_by,
      review_remark,
      approved_amount,
    });
    let extraPlans = [];
    try {
      if (status === "approved") {
        extraPlans = followupDAO.generatePlanForClaim(
          c.id,
          operator_id || reviewed_by,
          operator_name || review_remark ? "系统" : undefined,
        );
      }
    } catch (e) {
      console.warn("审核后生成跟进计划失败:", e.message);
    }
    success(
      res,
      { claim: c, extra_followups: extraPlans },
      status === "approved"
        ? "审核通过"
        : status === "rejected"
          ? "已驳回"
          : "已标记为审核中",
    );
  } catch (e) {
    fail(res, e.message);
  }
});

router.post("/claims/:id/pay", (req, res) => {
  try {
    const { payment_voucher, operator_id } = req.body;
    if (!operator_id) return fail(res, "操作人ID必填");
    const c = welfareDAO.markClaimPaid(
      req.params.id,
      payment_voucher || null,
      operator_id,
    );
    success(res, c, "已标记发放完成");
  } catch (e) {
    fail(res, e.message);
  }
});

module.exports = router;
