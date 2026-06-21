const http = require("http");

const BASE = "http://localhost:3008";

function request(method, path, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE);
    const options = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers: { "Content-Type": "application/json" },
    };
    const req = http.request(options, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        try {
          resolve({
            status: res.statusCode,
            body: data ? JSON.parse(data) : null,
          });
        } catch (e) {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });
    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

const log = (msg, color) => {
  const colors = {
    green: "\x1b[32m",
    red: "\x1b[31m",
    yellow: "\x1b[33m",
    cyan: "\x1b[36m",
    reset: "\x1b[0m",
  };
  console.log(`${colors[color] || ""}${msg}${colors.reset}`);
};

let pass = 0,
  fail = 0;
function assertEq(name, actual, expected, key) {
  const ok = key ? actual && actual[key] === expected : actual === expected;
  if (ok) {
    log(`  ✓ ${name}`, "green");
    pass++;
  } else {
    const got = key ? actual && actual[key] : actual;
    const show = typeof got === "object" ? JSON.stringify(got) : got;
    log(`  ✗ ${name} (expected=${expected}, got=${show})`, "red");
    fail++;
  }
}

const OP = { operator_id: "S001", operator_name: "权益专员" };
function unwrap(r) {
  return (r.body && r.body.data) || r.body;
}

async function main() {
  log("========== 健康检查 ==========", "cyan");
  const health = await request("GET", "/health");
  assertEq("服务健康检查通过", health.status, 200);

  log("\n========== 基础数据准备 ==========", "cyan");
  let workers = await request("GET", "/api/workers");
  let workerList = (workers.body && workers.body.data) || workers.body;
  if (!workerList || !workerList.length) {
    const create = await request("POST", "/api/workers", {
      name: "张阿姨",
      id_card: "330101198001011234",
      phone: "13800138000",
      work_type: "保姆",
    });
    workerList = [unwrap(create)];
    assertEq("创建家政人员", create.status, 200);
  }
  const worker = workerList[0];
  const workerId = worker.id;
  log(`  使用家政人员: ${worker.name} (id=${workerId})`, "yellow");

  let specialists = await request("GET", "/api/specialists");
  let spList = (specialists.body && specialists.body.data) || specialists.body;
  if (!spList || !spList.length) {
    const cs = await request("POST", "/api/specialists", {
      name: "李专员",
      employee_id: "EMP001",
      phone: "13900139000",
      specialty: "unpaid_wages",
      level: "senior",
    });
    spList = [unwrap(cs)];
    assertEq("创建权益专员", cs.status, 200);
  }
  const specialist = spList[0];
  const specialistId = specialist.id;
  log(`  使用权益专员: ${specialist.name} (id=${specialistId})`, "yellow");

  log("\n========== 样例一：欠薪调解工单 ==========", "cyan");
  const t1Create = await request("POST", "/api/tickets", {
    type: "unpaid_wages",
    worker_id: workerId,
    title: "张阿姨拖欠工资 8000 元",
    description: "东家拖欠 2 个月工资未付",
    priority: "high",
    risk_level: "high",
    involved_amount: 8000,
  });
  assertEq("1.1 创建欠薪工单成功", t1Create.status, 200);
  const t1 = unwrap(t1Create);
  log(`  工单编号: ${t1.ticket_no}`, "yellow");
  assertEq("1.2 初始状态为待受理", t1, "pending", "status");

  assertEq(
    "1.3 不能直接办结待受理工单",
    (
      await request("POST", `/api/tickets/${t1.id}/close`, {
        final_result: "x",
        ...OP,
      })
    ).status,
    400,
  );

  const t1Assign = await request("POST", `/api/tickets/${t1.id}/assign`, {
    specialist_id: specialistId,
    ...OP,
  });
  assertEq("1.4 受理分派成功", t1Assign.status, 200);
  assertEq("1.5 分派后状态为调解中", unwrap(t1Assign), "mediating", "status");

  const t1Mediate = await request("POST", `/api/tickets/${t1.id}/mediate`, {
    mediation_result: "agreed",
    mediation_summary: "达成一致，东家 3 天内支付 8000 元",
    ...OP,
  });
  assertEq("1.6 调解成功提交", t1Mediate.status, 200);
  assertEq("1.7 调解后状态为已调解", unwrap(t1Mediate), "mediated", "status");

  const t1Close = await request("POST", `/api/tickets/${t1.id}/close`, {
    final_result: "欠薪已全额支付，双方无异议",
    ...OP,
  });
  assertEq("1.8 办结工单成功", t1Close.status, 200);
  assertEq("1.9 办结后状态为已办结", unwrap(t1Close), "closed", "status");

  log("\n========== 样例二：工伤帮扶（工单+申领） ==========", "cyan");
  const t2Create = await request("POST", "/api/tickets", {
    type: "work_injury",
    worker_id: workerId,
    title: "工作中摔伤工伤认定",
    description: "擦窗时滑倒致手腕骨折",
    priority: "high",
    risk_level: "high",
  });
  assertEq("2.1 创建工伤工单成功", t2Create.status, 200);
  const t2 = unwrap(t2Create);
  assertEq("2.2 初始状态为待受理", t2, "pending", "status");

  const t2Assign = await request("POST", `/api/tickets/${t2.id}/assign`, {
    specialist_id: specialistId,
    ...OP,
  });
  assertEq("2.3 受理分派成功", t2Assign.status, 200);

  const requiredDocs = JSON.stringify([
    { name: "身份证", required: true },
    { name: "工伤认定书", required: true },
  ]);
  const submittedDocs = JSON.stringify([
    { name: "身份证", provided: true },
    { name: "工伤认定书", provided: true },
  ]);
  const cp = await request("POST", "/api/welfare/policies", {
    policy_code: "TEST_INJURY_" + Date.now(),
    policy_name: "测试工伤帮扶救助",
    category: "welfare",
    description: "测试用工伤帮扶",
    eligibility: "已进行工伤认定",
    benefit_amount: 5000,
    benefit_period: "一次性",
    required_documents: requiredDocs,
  });
  const injuryPolicy = unwrap(cp);
  assertEq("2.3b 创建工伤帮扶政策", cp.status, 200);
  log(
    `  使用政策: ${injuryPolicy.policy_name} (id=${injuryPolicy.id})`,
    "yellow",
  );

  const reg = await request("POST", "/api/welfare/worker-policies/register", {
    worker_id: workerId,
    policy_id: injuryPolicy.id,
  });
  assertEq("2.3a 政策登记成功", reg.status, 200);

  const claim = await request("POST", "/api/welfare/claims", {
    worker_id: workerId,
    policy_id: injuryPolicy.id,
    submitted_documents: submittedDocs,
    ...OP,
  });
  if (claim.status !== 200)
    log(`    [debug] 申领失败原因: ${JSON.stringify(claim.body)}`, "yellow");
  assertEq("2.4 工伤帮扶申领提交", claim.status, 200);
  const claimData = unwrap(claim);
  const c = (claimData && claimData.claim) || claimData;
  assertEq("2.5 申领状态为待受理", c, "pending", "status");

  const review = await request("POST", `/api/welfare/claims/${c.id}/review`, {
    status: "approved",
    reviewed_by: specialistId,
    approved_amount: 3000,
    ...OP,
  });
  if (review.status !== 200)
    log(`    [debug] 审核失败原因: ${JSON.stringify(review.body)}`, "yellow");
  assertEq("2.6 申领审核通过", review.status, 200);

  const paid = await request("POST", `/api/welfare/claims/${c.id}/pay`, {
    payment_voucher: "PAY20250101001",
    operator_id: specialistId,
  });
  assertEq("2.7 申领标记发放", paid.status, 200);
  assertEq("2.8 发放后状态为已发放", unwrap(paid), "paid", "status");

  log("\n========== 样例三：升级退回（升级→降级→调解） ==========", "cyan");
  const t3Create = await request("POST", "/api/tickets", {
    type: "contract_dispute",
    worker_id: workerId,
    title: "合同重大分歧需上级介入",
    description: "服务内容条款双方严重争议",
    priority: "high",
    risk_level: "medium",
    involved_amount: 12000,
  });
  assertEq("3.1 创建合同纠纷工单", t3Create.status, 200);
  const t3 = unwrap(t3Create);

  const t3Assign = await request("POST", `/api/tickets/${t3.id}/assign`, {
    specialist_id: specialistId,
    ...OP,
  });
  assertEq("3.2 受理分派成功", t3Assign.status, 200);
  assertEq("3.3 分派后状态为调解中", unwrap(t3Assign), "mediating", "status");

  const escalate = await request("POST", `/api/tickets/${t3.id}/escalate`, {
    escalated_reason: "双方分歧严重，基层无法协调",
    ...OP,
  });
  assertEq("3.4 升级工单成功", escalate.status, 200);
  assertEq("3.5 升级后状态为已升级", unwrap(escalate), "escalated", "status");

  assertEq(
    "3.6 已升级工单不能直接调解",
    (
      await request("POST", `/api/tickets/${t3.id}/mediate`, {
        mediation_result: "agreed",
        mediation_summary: "x",
        ...OP,
      })
    ).status,
    400,
  );

  const deescalate = await request("POST", `/api/tickets/${t3.id}/deescalate`, {
    deescalate_reason: "上级指导后，双方态度软化，转回基层调解",
    ...OP,
  });
  if (deescalate.status !== 200)
    log(
      `    [debug] 降级失败原因: ${JSON.stringify(deescalate.body)}`,
      "yellow",
    );
  assertEq("3.7 退回（降级）工单成功", deescalate.status, 200);
  assertEq(
    "3.8 降级后状态回到调解中",
    unwrap(deescalate),
    "mediating",
    "status",
  );

  const t3Mediate = await request("POST", `/api/tickets/${t3.id}/mediate`, {
    mediation_result: "partially_agreed",
    mediation_summary: "核心争议达成一致，附加条款另行约定",
    ...OP,
  });
  if (t3Mediate.status !== 200)
    log(
      `    [debug] 调解失败原因: ${JSON.stringify(t3Mediate.body)}`,
      "yellow",
    );
  assertEq("3.9 降级后可正常调解", t3Mediate.status, 200);

  log("\n========== 统计与一致性校验 ==========", "cyan");
  const dashboard = await request("GET", "/api/statistics/dashboard");
  assertEq("4.1 Dashboard 正常返回", dashboard.status, 200);
  const dash = unwrap(dashboard);
  if (dash && dash.overview) {
    log(`  总工单: ${dash.overview.total_tickets}`, "yellow");
    log(`  已办结: ${dash.overview.closed_tickets}`, "yellow");
  }

  const consistency = await request("GET", "/api/statistics/consistency-check");
  assertEq("4.2 一致性校验返回", consistency.status, 200);
  const con = unwrap(consistency);
  if (con && con.is_consistent !== undefined) {
    assertEq(
      `4.3 一致性校验通过 (${con.checks_passed || 0}/${con.total_checks || 0})`,
      con,
      true,
      "is_consistent",
    );
  }

  log("\n========== 总结 ==========", "cyan");
  log(`  通过: ${pass}`, "green");
  log(`  失败: ${fail}`, fail > 0 ? "red" : "green");
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error("测试执行失败:", e);
  process.exit(1);
});
