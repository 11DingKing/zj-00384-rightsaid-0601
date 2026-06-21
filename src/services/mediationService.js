const {
  PARTICIPANT_TYPES,
  PARTICIPANT_TYPE_LABELS,
  ATTITUDE_TYPES,
  ATTITUDE_LABELS,
  MEDIATION_RESULTS,
  MEDIATION_RESULT_LABELS,
  MEDIATION_SUCCESS_RESULTS,
  MEDIATION_FAILURE_RESULTS,
  TICKET_TYPE_LABELS,
  TICKET_STATUS_LABELS,
} = require("../database/constants");

function validateMediationRecordInput(data) {
  const result = {
    valid: false,
    reasons: [],
    cleaned: {
      participants: [],
    },
  };
  if (!data.ticket_id) {
    result.reasons.push("工单ID（ticket_id）不能为空");
  }
  if (!data.summary || !String(data.summary).trim()) {
    result.reasons.push("调解纪要（summary）不能为空");
  }
  if (data.participants && !Array.isArray(data.participants)) {
    result.reasons.push("participants 必须是数组");
  }
  if (data.participants && Array.isArray(data.participants)) {
    data.participants.forEach((p) => {
      if (!p.participant_type || !p.participant_name) return;
      if (!Object.values(PARTICIPANT_TYPES).includes(p.participant_type))
        return;
      if (p.attitude && !Object.values(ATTITUDE_TYPES).includes(p.attitude))
        return;
      result.cleaned.participants.push(p);
    });
  }
  result.valid = result.reasons.length === 0;
  return result;
}

function validateParticipantInput(data) {
  const result = {
    valid: false,
    reasons: [],
  };
  if (!data.participant_type || !data.participant_name) {
    result.reasons.push("参与方类型和名称不能为空");
  }
  if (
    data.participant_type &&
    !Object.values(PARTICIPANT_TYPES).includes(data.participant_type)
  ) {
    result.reasons.push("无效的参与方类型");
  }
  if (data.attitude && !Object.values(ATTITUDE_TYPES).includes(data.attitude)) {
    result.reasons.push("无效的态度类型");
  }
  result.valid = result.reasons.length === 0;
  return result;
}

function enrichParticipant(p) {
  if (!p) return null;
  return {
    ...p,
    participant_type_label:
      PARTICIPANT_TYPE_LABELS[p.participant_type] || p.participant_type,
    attitude_label: ATTITUDE_LABELS[p.attitude] || p.attitude || "未记录",
  };
}

function enrichMediationRecord(r) {
  if (!r) return null;
  const enriched = { ...r };
  if (r.ticket_type) {
    enriched.ticket_type_label =
      TICKET_TYPE_LABELS[r.ticket_type] || r.ticket_type;
  }
  if (r.ticket_status) {
    enriched.ticket_status_label =
      TICKET_STATUS_LABELS[r.ticket_status] || r.ticket_status;
  }
  return enriched;
}

function isMediationSuccess(result) {
  return MEDIATION_SUCCESS_RESULTS.includes(result);
}

function isMediationFailure(result) {
  return MEDIATION_FAILURE_RESULTS.includes(result);
}

function buildMediationSummary(records = []) {
  const total_rounds = records.length;
  const last_record = records.length ? records[records.length - 1] : null;
  const first_record = records.length ? records[0] : null;
  const participants_map = {};

  records.forEach((r) => {
    const participants = r.participants || [];
    participants.forEach((p) => {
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
    if (["resistant", "unavailable"].includes(p.latest_attitude))
      resistant_count++;
  });

  return {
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

function generateMediationLogRemark(round_no, next_action) {
  return `第${round_no}轮调解纪要已记录；下一步：${next_action || "无"}`;
}

module.exports = {
  validateMediationRecordInput,
  validateParticipantInput,
  enrichParticipant,
  enrichMediationRecord,
  isMediationSuccess,
  isMediationFailure,
  buildMediationSummary,
  generateMediationLogRemark,
  MEDIATION_RESULTS,
  MEDIATION_RESULT_LABELS,
  MEDIATION_SUCCESS_RESULTS,
  MEDIATION_FAILURE_RESULTS,
  PARTICIPANT_TYPES,
  PARTICIPANT_TYPE_LABELS,
  ATTITUDE_TYPES,
  ATTITUDE_LABELS,
};
