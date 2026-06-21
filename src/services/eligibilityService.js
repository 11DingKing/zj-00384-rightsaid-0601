const {
  CLAIM_STATUSES,
  CLAIM_OPEN_STATUSES,
  CLAIM_FINAL_STATUSES,
  CLAIM_BENEFIT_STATUSES,
  CLAIM_STATUS_GROUPS,
  ELIGIBILITY_STATUSES,
  ELIGIBILITY_STATUS_LABELS,
  parseDocumentList,
  checkDocumentsComplete,
  isClaimOpen,
  isClaimFinal,
  isClaimBenefit,
  getClaimStatusGroup,
} = require("../database/constants");

const CLAIM_ACTION_TYPES = {
  SUBMIT: "submit",
  REVIEW: "review",
  APPROVE: "approve",
  REJECT: "reject",
  PAY: "pay",
};

const CLAIM_STATUS_FLOW = {
  [CLAIM_STATUSES.PENDING]: [
    CLAIM_STATUSES.REVIEWING,
    CLAIM_STATUSES.APPROVED,
    CLAIM_STATUSES.REJECTED,
  ],
  [CLAIM_STATUSES.REVIEWING]: [
    CLAIM_STATUSES.APPROVED,
    CLAIM_STATUSES.REJECTED,
  ],
  [CLAIM_STATUSES.APPROVED]: [CLAIM_STATUSES.PAID],
  [CLAIM_STATUSES.REJECTED]: [],
  [CLAIM_STATUSES.PAID]: [],
};

function canTransitionClaimStatus(from, to) {
  const allowed = CLAIM_STATUS_FLOW[from];
  return allowed ? allowed.includes(to) : false;
}

function validateClaimStatusTransition(fromStatus, toStatus) {
  const result = {
    from: fromStatus,
    to: toStatus,
    allowed: false,
    reasons: [],
  };
  if (!fromStatus) {
    result.reasons.push("当前状态缺失");
    return result;
  }
  if (!toStatus) {
    result.reasons.push("目标状态缺失");
    return result;
  }
  if (!Object.values(CLAIM_STATUSES).includes(toStatus)) {
    result.reasons.push(`无效的目标状态：${toStatus}`);
    return result;
  }
  if (!canTransitionClaimStatus(fromStatus, toStatus)) {
    result.reasons.push(`不允许从${fromStatus}流转到${toStatus}`);
  } else {
    result.allowed = true;
  }
  return result;
}

function validateClaimAction(action, claim) {
  const result = {
    action,
    allowed: false,
    required_fields: [],
    reasons: [],
  };
  if (!claim) {
    result.reasons.push("申领不存在");
    return result;
  }
  switch (action) {
    case CLAIM_ACTION_TYPES.REVIEW:
      if (
        ![CLAIM_STATUSES.PENDING, CLAIM_STATUSES.REVIEWING].includes(
          claim.status,
        )
      ) {
        result.reasons.push("当前状态不允许审核");
      } else {
        result.allowed = true;
        result.required_fields = ["status", "reviewed_by"];
      }
      break;
    case CLAIM_ACTION_TYPES.PAY:
      if (claim.status !== CLAIM_STATUSES.APPROVED) {
        result.reasons.push("仅已审核通过的申领可标记发放");
      } else {
        result.allowed = true;
        result.required_fields = ["operator_id"];
      }
      break;
    default:
      result.reasons.push(`未知的操作类型：${action}`);
  }
  return result;
}

function validateClaimSubmissionInput({ worker_id, policy_id }) {
  const result = {
    valid: false,
    reasons: [],
  };
  if (!worker_id) {
    result.reasons.push("家政人员ID（worker_id）必填");
  }
  if (!policy_id) {
    result.reasons.push("政策ID（policy_id）必填");
  }
  result.valid = result.reasons.length === 0;
  return result;
}

function validateClaimReviewInput({ status, reviewed_by, approved_amount }) {
  const result = {
    valid: false,
    reasons: [],
  };
  if (!status) {
    result.reasons.push("审核状态（status）必填");
  } else if (!["reviewing", "approved", "rejected"].includes(status)) {
    result.reasons.push("无效的审核状态");
  }
  if (!reviewed_by) {
    result.reasons.push("审核人（reviewed_by）必填");
  }
  if (status === "approved" && (!approved_amount || approved_amount <= 0)) {
    result.reasons.push("通过审核必须填写批准金额（approved_amount）");
  }
  result.valid = result.reasons.length === 0;
  return result;
}

function buildEligibilityCheckResult({
  worker,
  policy,
  workerPolicy,
  submitted_documents,
}) {
  const result = {
    worker_id: worker?.id || null,
    policy_id: policy?.id || null,
    worker: null,
    policy: null,
    worker_policy: null,
    qualification: {
      worker_exists: false,
      worker_active: false,
      registered: false,
      eligible: false,
      passed: false,
    },
    materials: {
      required: [],
      submitted: [],
      missing: [],
      complete: false,
    },
    passed: false,
    reasons: [],
  };

  if (!worker) {
    result.reasons.push("人员不存在，无法申领");
    return result;
  }
  result.qualification.worker_exists = true;
  result.worker = {
    id: worker.id,
    name: worker.name,
    status: worker.status,
    status_label: worker.status === "active" ? "在册" : worker.status,
  };
  if (worker.status !== "active") {
    result.reasons.push(
      `人员状态为「${worker.status}」非在册，不符合申领条件`,
    );
  } else {
    result.qualification.worker_active = true;
  }

  if (!policy) {
    result.reasons.push("政策不存在");
    return result;
  }
  result.policy = {
    id: policy.id,
    policy_code: policy.policy_code,
    policy_name: policy.policy_name,
    category: policy.category,
    status: policy.status,
    eligibility: policy.eligibility,
    required_documents: policy.required_documents,
  };
  if (policy.status !== "active") {
    result.reasons.push("政策未启用，不可申领");
  }

  if (!workerPolicy) {
    result.reasons.push(
      "人员未登记该政策，不可直接申领（需先办理人员保障档案登记）",
    );
  } else {
    result.worker_policy = {
      id: workerPolicy.id,
      eligibility_status: workerPolicy.eligibility_status,
      eligibility_status_label:
        ELIGIBILITY_STATUS_LABELS[workerPolicy.eligibility_status] ||
        workerPolicy.eligibility_status,
      register_date: workerPolicy.register_date,
    };
    result.qualification.registered = true;
    if (workerPolicy.eligibility_status === ELIGIBILITY_STATUSES.ELIGIBLE) {
      result.qualification.eligible = true;
    } else {
      result.reasons.push(
        `人员资格状态为「${ELIGIBILITY_STATUS_LABELS[workerPolicy.eligibility_status] || workerPolicy.eligibility_status}」，不符合申领条件`,
      );
    }
  }

  result.qualification.passed =
    result.qualification.worker_active &&
    result.qualification.registered &&
    result.qualification.eligible &&
    policy.status === "active";

  const materials = checkDocumentsComplete(
    policy.required_documents,
    submitted_documents,
  );
  result.materials = materials;
  if (!materials.complete) {
    result.reasons.push(
      `申领材料不齐全，缺少：${materials.missing.join("、") || "必填材料"}`,
    );
  }

  result.passed = result.qualification.passed && materials.complete;
  return result;
}

module.exports = {
  CLAIM_ACTION_TYPES,
  CLAIM_STATUS_FLOW,
  canTransitionClaimStatus,
  validateClaimStatusTransition,
  validateClaimAction,
  validateClaimSubmissionInput,
  validateClaimReviewInput,
  buildEligibilityCheckResult,
  parseDocumentList,
  checkDocumentsComplete,
  isClaimOpen,
  isClaimFinal,
  isClaimBenefit,
  getClaimStatusGroup,
};
