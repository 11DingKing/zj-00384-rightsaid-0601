const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

const dbDir = path.join(__dirname, "..", "..", "data");
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}
const dbPath = path.join(dbDir, "rights_ticket_system.db");
const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

function createTables() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS domestic_workers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      id_card TEXT UNIQUE NOT NULL,
      phone TEXT NOT NULL,
      address TEXT,
      work_type TEXT,
      register_date TEXT NOT NULL,
      status TEXT DEFAULT 'active',
      created_at TEXT DEFAULT (datetime('now','localtime')),
      updated_at TEXT DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS specialists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      employee_id TEXT UNIQUE NOT NULL,
      phone TEXT NOT NULL,
      specialty TEXT NOT NULL,
      level TEXT DEFAULT 'junior',
      supervisor_id INTEGER,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      updated_at TEXT DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (supervisor_id) REFERENCES specialists(id)
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_no TEXT UNIQUE NOT NULL,
      worker_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      specialist_id INTEGER,
      client_name TEXT,
      client_phone TEXT,
      client_company TEXT,
      mediation_result TEXT,
      mediation_summary TEXT,
      escalated_to INTEGER,
      escalated_reason TEXT,
      policy_reference TEXT,
      final_result TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      accepted_at TEXT,
      mediated_at TEXT,
      escalated_at TEXT,
      closed_at TEXT,
      updated_at TEXT DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (worker_id) REFERENCES domestic_workers(id),
      FOREIGN KEY (specialist_id) REFERENCES specialists(id),
      FOREIGN KEY (escalated_to) REFERENCES specialists(id)
    );

    CREATE TABLE IF NOT EXISTS communications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL,
      communicator_type TEXT NOT NULL,
      communicator_name TEXT NOT NULL,
      communicator_role TEXT,
      content TEXT NOT NULL,
      communication_type TEXT DEFAULT 'text',
      created_at TEXT DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ticket_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      previous_status TEXT,
      new_status TEXT,
      operator_type TEXT NOT NULL,
      operator_id INTEGER,
      operator_name TEXT NOT NULL,
      remark TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS welfare_policies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      policy_code TEXT UNIQUE NOT NULL,
      policy_name TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      eligibility TEXT NOT NULL,
      benefit_amount REAL,
      benefit_period TEXT,
      required_documents TEXT,
      status TEXT DEFAULT 'active',
      created_at TEXT DEFAULT (datetime('now','localtime')),
      updated_at TEXT DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS worker_policies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      worker_id INTEGER NOT NULL,
      policy_id INTEGER NOT NULL,
      register_date TEXT NOT NULL,
      eligibility_status TEXT DEFAULT 'eligible',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (worker_id) REFERENCES domestic_workers(id) ON DELETE CASCADE,
      FOREIGN KEY (policy_id) REFERENCES welfare_policies(id)
    );

    CREATE TABLE IF NOT EXISTS policy_claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      claim_no TEXT UNIQUE NOT NULL,
      worker_id INTEGER NOT NULL,
      policy_id INTEGER NOT NULL,
      worker_policy_id INTEGER NOT NULL,
      application_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      submitted_documents TEXT,
      review_date TEXT,
      reviewed_by INTEGER,
      review_remark TEXT,
      approved_amount REAL,
      payment_date TEXT,
      payment_voucher TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      updated_at TEXT DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (worker_id) REFERENCES domestic_workers(id),
      FOREIGN KEY (policy_id) REFERENCES welfare_policies(id),
      FOREIGN KEY (worker_policy_id) REFERENCES worker_policies(id),
      FOREIGN KEY (reviewed_by) REFERENCES specialists(id)
    );

    CREATE INDEX IF NOT EXISTS idx_tickets_type ON tickets(type);
    CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
    CREATE INDEX IF NOT EXISTS idx_tickets_worker ON tickets(worker_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_specialist ON tickets(specialist_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_created ON tickets(created_at);
    CREATE INDEX IF NOT EXISTS idx_communications_ticket ON communications(ticket_id);
    CREATE INDEX IF NOT EXISTS idx_ticket_logs_ticket ON ticket_logs(ticket_id);
    CREATE INDEX IF NOT EXISTS idx_worker_policies_worker ON worker_policies(worker_id);
    CREATE INDEX IF NOT EXISTS idx_policy_claims_worker ON policy_claims(worker_id);
    CREATE INDEX IF NOT EXISTS idx_policy_claims_status ON policy_claims(status);
  `);

  console.log("数据库表结构创建完成");
}

function seedData() {
  const workerCount = db
    .prepare("SELECT COUNT(*) as count FROM domestic_workers")
    .get().count;
  if (workerCount > 0) {
    console.log("种子数据已存在，跳过初始化");
    return;
  }

  const insertWorker = db.prepare(`
    INSERT INTO domestic_workers (name, id_card, phone, address, work_type, register_date, status)
    VALUES (?, ?, ?, ?, ?, ?, 'active')
  `);

  const workers = [
    [
      "张桂芳",
      "330102197503152345",
      "13812345678",
      "杭州市拱墅区朝晖街道",
      "月嫂",
      "2023-03-15",
    ],
    [
      "李秀英",
      "330103197806203456",
      "13923456789",
      "杭州市西湖区文新街道",
      "育儿嫂",
      "2023-05-20",
    ],
    [
      "王美华",
      "330104198009104567",
      "13734567890",
      "杭州市江干区闸弄口街道",
      "保姆",
      "2023-07-01",
    ],
    [
      "赵秀兰",
      "330105197212055678",
      "13645678901",
      "杭州市滨江区长河街道",
      "钟点工",
      "2023-08-10",
    ],
    [
      "陈淑珍",
      "330106198502186789",
      "13556789012",
      "杭州市上城区清波街道",
      "护工",
      "2023-09-25",
    ],
    [
      "刘玉琴",
      "330107197607227890",
      "13467890123",
      "杭州市下城区长庆街道",
      "月嫂",
      "2023-11-05",
    ],
    [
      "周桂兰",
      "330108198204308901",
      "13378901234",
      "杭州市余杭区良渚街道",
      "育儿嫂",
      "2024-01-15",
    ],
    [
      "吴丽娟",
      "330109197911129012",
      "13289012345",
      "杭州市萧山区城厢街道",
      "保姆",
      "2024-03-01",
    ],
  ];

  const workerIds = [];
  workers.forEach((w) => {
    const info = insertWorker.run(w[0], w[1], w[2], w[3], w[4], w[5]);
    workerIds.push(info.lastInsertRowid);
  });

  const insertSpecialist = db.prepare(`
    INSERT INTO specialists (name, employee_id, phone, specialty, level, supervisor_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const director = insertSpecialist.run(
    "赵明远",
    "DIR001",
    "13900001111",
    "综合管理",
    "director",
    null,
  );
  const directorId = director.lastInsertRowid;

  const specialistsInfo = [
    ["钱晓红", "SPR001", "13900002222", "unpaid_wages", "senior", directorId],
    ["孙建国", "SPR002", "13900003333", "work_injury", "senior", directorId],
    [
      "李文静",
      "SPR003",
      "13900004444",
      "contract_dispute",
      "senior",
      directorId,
    ],
    [
      "周雨婷",
      "SPR004",
      "13900005555",
      "complaint_appeal",
      "senior",
      directorId,
    ],
    ["郑文博", "SPR005", "13900006666", "unpaid_wages", "junior", null],
    ["冯雪梅", "SPR006", "13900007777", "work_injury", "junior", null],
    ["陈志刚", "SPR007", "13900008888", "contract_dispute", "junior", null],
    ["黄丽丽", "SPR008", "13900009999", "complaint_appeal", "junior", null],
  ];

  const specialistIds = [directorId];
  specialistsInfo.forEach((s) => {
    const info = insertSpecialist.run(s[0], s[1], s[2], s[3], s[4], s[5]);
    specialistIds.push(info.lastInsertRowid);
  });

  db.prepare("UPDATE specialists SET supervisor_id = ? WHERE id = ?").run(
    directorId,
    specialistIds[5],
  );
  db.prepare("UPDATE specialists SET supervisor_id = ? WHERE id = ?").run(
    directorId,
    specialistIds[6],
  );
  db.prepare("UPDATE specialists SET supervisor_id = ? WHERE id = ?").run(
    directorId,
    specialistIds[7],
  );
  db.prepare("UPDATE specialists SET supervisor_id = ? WHERE id = ?").run(
    directorId,
    specialistIds[8],
  );

  const insertPolicy = db.prepare(`
    INSERT INTO welfare_policies (policy_code, policy_name, category, description, eligibility, benefit_amount, benefit_period, required_documents, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')
  `);

  const policies = [
    [
      "INS-001",
      "家政人员意外伤害保险",
      "insurance",
      "为家政服务人员提供在职期间意外伤害保障",
      "已注册家政人员，年龄18-60周岁",
      300,
      "每年",
      "身份证、工作证明",
      "active",
    ],
    [
      "SUB-001",
      "灵活就业社保补贴",
      "subsidy",
      "对以灵活就业身份缴纳社保的家政人员给予补贴",
      "本市户籍，就业困难人员，缴纳灵活就业社保",
      500,
      "每月",
      "身份证、社保缴费证明、就业困难认定",
      "active",
    ],
    [
      "SUB-002",
      "家政服务岗位补贴",
      "subsidy",
      "家政服务企业招用就业困难人员给予岗位补贴",
      "家政企业在岗人员，签订一年以上劳动合同",
      3000,
      "每人",
      "身份证、劳动合同、社保缴费记录",
      "active",
    ],
    [
      "INS-002",
      "家政人员职业责任保险",
      "insurance",
      "保障家政人员服务期间因过失造成客户损失的赔偿责任",
      "在职家政人员，经正规培训上岗",
      200,
      "每年",
      "身份证、培训证书、工作证明",
      "active",
    ],
    [
      "SUB-003",
      "家政技能培训补贴",
      "subsidy",
      "家政人员参加职业技能培训并取得证书的培训费用补贴",
      "在岗家政人员，参加指定培训并考核合格",
      800,
      "每次",
      "身份证、培训证书、缴费凭证",
      "active",
    ],
    [
      "WEL-001",
      "困难家政人员帮扶基金",
      "welfare",
      "对生活困难的家政人员给予一次性帮扶救助",
      "家庭人均收入低于当地低保标准2倍",
      5000,
      "一次性",
      "身份证、收入证明、困难证明材料",
      "active",
    ],
  ];

  const policyIds = [];
  policies.forEach((p) => {
    const info = insertPolicy.run(
      p[0],
      p[1],
      p[2],
      p[3],
      p[4],
      p[5],
      p[6],
      p[7],
    );
    policyIds.push(info.lastInsertRowid);
  });

  const insertWorkerPolicy = db.prepare(`
    INSERT INTO worker_policies (worker_id, policy_id, register_date, eligibility_status, notes)
    VALUES (?, ?, ?, 'eligible', ?)
  `);

  const workerPolicyData = [
    [workerIds[0], policyIds[0], "2023-03-20", "基础意外伤害险已生效"],
    [workerIds[0], policyIds[4], "2023-06-10", "月嫂高级技能培训补贴"],
    [workerIds[1], policyIds[0], "2023-05-25", "基础意外伤害险已生效"],
    [workerIds[1], policyIds[1], "2023-06-01", "灵活就业社保补贴申请中"],
    [workerIds[2], policyIds[0], "2023-07-05", "基础意外伤害险已生效"],
    [workerIds[2], policyIds[3], "2023-07-10", "职业责任保险已投保"],
    [workerIds[3], policyIds[0], "2023-08-15", "基础意外伤害险已生效"],
    [workerIds[4], policyIds[0], "2023-09-30", "基础意外伤害险已生效"],
    [workerIds[4], policyIds[5], "2024-01-10", "困难帮扶基金已受理"],
    [workerIds[5], policyIds[0], "2023-11-10", "基础意外伤害险已生效"],
    [workerIds[5], policyIds[2], "2024-02-15", "岗位补贴待审核"],
    [workerIds[6], policyIds[0], "2024-01-20", "基础意外伤害险已生效"],
    [workerIds[6], policyIds[4], "2024-04-05", "育儿嫂培训补贴申请中"],
    [workerIds[7], policyIds[0], "2024-03-10", "基础意外伤害险已生效"],
  ];

  const workerPolicyIds = [];
  workerPolicyData.forEach((wp) => {
    const info = insertWorkerPolicy.run(wp[0], wp[1], wp[2], wp[3]);
    workerPolicyIds.push(info.lastInsertRowid);
  });

  const insertClaim = db.prepare(`
    INSERT INTO policy_claims (claim_no, worker_id, policy_id, worker_policy_id, application_date, status, submitted_documents, review_date, reviewed_by, review_remark, approved_amount, payment_date, payment_voucher)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const claims = [
    [
      "CLM202401001",
      workerIds[0],
      policyIds[4],
      workerPolicyIds[1],
      "2023-06-15",
      "approved",
      "身份证、高级月嫂证书、培训缴费发票",
      "2023-06-25",
      specialistIds[1],
      "材料齐全，符合补贴条件",
      800,
      "2023-06-30",
      "PAY20230630001",
    ],
    [
      "CLM202401002",
      workerIds[1],
      policyIds[1],
      workerPolicyIds[3],
      "2023-06-05",
      "reviewing",
      "身份证、就业困难认定书、社保缴费明细6个月",
      null,
      null,
      "待核实社保缴费情况",
      null,
      null,
      null,
    ],
    [
      "CLM202401003",
      workerIds[4],
      policyIds[5],
      workerPolicyIds[8],
      "2024-01-12",
      "pending",
      "身份证、低保证明、医疗费用单据",
      null,
      null,
      null,
      null,
      null,
      null,
    ],
    [
      "CLM202401004",
      workerIds[5],
      policyIds[2],
      workerPolicyIds[10],
      "2024-02-20",
      "reviewing",
      "身份证、劳动合同、社保缴费记录3个月",
      null,
      specialistIds[1],
      "合同期限需确认",
      null,
      null,
      null,
    ],
    [
      "CLM202401005",
      workerIds[2],
      policyIds[3],
      workerPolicyIds[5],
      "2023-07-15",
      "approved",
      "身份证、培训合格证、工作证明",
      "2023-07-20",
      specialistIds[2],
      "职业责任保险已生效",
      200,
      "2023-07-25",
      "PAY20230725003",
    ],
    [
      "CLM202401006",
      workerIds[0],
      policyIds[0],
      workerPolicyIds[0],
      "2023-03-20",
      "approved",
      "身份证、工作证明",
      "2023-03-22",
      specialistIds[1],
      "意外险年度保单已出单",
      300,
      "2023-03-25",
      "PAY20230325001",
    ],
  ];

  claims.forEach((c) => {
    insertClaim.run(
      c[0],
      c[1],
      c[2],
      c[3],
      c[4],
      c[5],
      c[6],
      c[7],
      c[8],
      c[9],
      c[10],
      c[11],
      c[12],
    );
  });

  const insertTicket = db.prepare(`
    INSERT INTO tickets (ticket_no, worker_id, type, title, description, status, specialist_id, client_name, client_phone, client_company, mediation_result, mediation_summary, escalated_to, escalated_reason, policy_reference, final_result, created_at, accepted_at, mediated_at, escalated_at, closed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertLog = db.prepare(`
    INSERT INTO ticket_logs (ticket_id, action, previous_status, new_status, operator_type, operator_id, operator_name, remark)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertComm = db.prepare(`
    INSERT INTO communications (ticket_id, communicator_type, communicator_name, communicator_role, content, communication_type)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const ticket1Id = insertTicket.run(
    "TK202406001",
    workerIds[0],
    "unpaid_wages",
    "客户拖欠月嫂服务费28000元",
    "2024年3月至5月期间为客户提供月嫂服务90天，约定服务费38000元，客户仅支付10000元，剩余28000元以服务不满意为由拒绝支付。多次协商无果，请求协助追讨。",
    "mediating",
    specialistIds[1],
    "沈女士",
    "13805710001",
    "个人家庭雇主",
    null,
    null,
    null,
    null,
    null,
    null,
    "2024-06-01 09:30:00",
    "2024-06-01 10:15:00",
    null,
    null,
    null,
  ).lastInsertRowid;

  insertLog.run(
    ticket1Id,
    "create",
    null,
    "pending",
    "worker",
    workerIds[0],
    "张桂芳",
    "提交欠薪诉求工单",
  );
  insertLog.run(
    ticket1Id,
    "accept",
    "pending",
    "mediating",
    "specialist",
    specialistIds[1],
    "钱晓红",
    "分派至欠薪组钱晓红受理",
  );
  insertComm.run(
    ticket1Id,
    "worker",
    "张桂芳",
    "家政人员",
    "我从3月1日开始在沈女士家做月嫂，做到5月30日，共90天。之前说好38000元，她只给了1万。说我夜间照顾不够好，但宝宝一直很健康。",
    "text",
  );
  insertComm.run(
    ticket1Id,
    "specialist",
    "钱晓红",
    "权益专员",
    "您的情况已记录，请提供双方签订的服务合同或协议，以及已收款的转账记录。我们会联系对方核实情况。",
    "text",
  );
  insertComm.run(
    ticket1Id,
    "worker",
    "张桂芳",
    "家政人员",
    "合同照片和转账记录已经拍照上传了，麻烦您看看。",
    "image",
  );
  insertComm.run(
    ticket1Id,
    "client",
    "沈女士",
    "客户方",
    "阿姨整体还行，但有几次宝宝哭了很久她才醒，我们要求退费也是合理的。最多再给5000元。",
    "text",
  );

  const ticket2Id = insertTicket.run(
    "TK202406002",
    workerIds[4],
    "work_injury",
    "擦窗摔伤骨折，雇主拒绝承担医疗费用",
    "2024年5月28日在雇主家做保洁擦窗时从凳子上摔下，导致右手桡骨骨折，住院治疗花费18000元。雇主认为是自己不小心造成，拒绝赔偿。请求协助认定工伤责任并追讨医疗费用。",
    "escalated",
    specialistIds[2],
    "马先生",
    "13805710002",
    "个人家庭雇主",
    null,
    null,
    directorId,
    "雇主态度强硬，拒绝任何调解，且涉及工伤认定专业法律问题，需主任级介入并对接法律援助",
    "对接工伤保险先行赔付及法律援助中心",
    null,
    "2024-06-02 14:20:00",
    "2024-06-02 15:00:00",
    null,
    "2024-06-10 11:30:00",
    null,
  ).lastInsertRowid;

  insertLog.run(
    ticket2Id,
    "create",
    null,
    "pending",
    "worker",
    workerIds[4],
    "陈淑珍",
    "提交工伤诉求工单",
  );
  insertLog.run(
    ticket2Id,
    "accept",
    "pending",
    "mediating",
    "specialist",
    specialistIds[2],
    "孙建国",
    "分派至工伤组孙建国受理",
  );
  insertLog.run(
    ticket2Id,
    "escalate",
    "mediating",
    "escalated",
    "specialist",
    specialistIds[2],
    "孙建国",
    "调解失败，升级至主任并申请法律援助",
  );
  insertComm.run(
    ticket2Id,
    "worker",
    "陈淑珍",
    "家政人员",
    "当时在客厅擦落地窗，雇主让我踩那个折叠凳，我擦上面的时候凳子一晃就摔下来了。手先着地，当时就不能动了。",
    "text",
  );
  insertComm.run(
    ticket2Id,
    "specialist",
    "孙建国",
    "权益专员",
    "已联系您的主治医师获取诊断证明，同时核实意外伤害保险保单情况。保险可先行赔付部分，剩余部分需与雇主协商。",
    "text",
  );
  insertComm.run(
    ticket2Id,
    "client",
    "马先生",
    "客户方",
    "是她自己站不稳摔的，我家凳子没问题。我们出于人道主义已经付了2000元检查费了，其他的不负责。",
    "text",
  );
  insertComm.run(
    ticket2Id,
    "specialist",
    "孙建国",
    "权益专员",
    "根据民法典相关规定，提供劳务一方因劳务受到损害的，根据双方各自的过错承担相应的责任。雇主提供的作业环境和工具有安全保障义务。建议您方承担部分责任。",
    "text",
  );
  insertComm.run(
    ticket2Id,
    "client",
    "马先生",
    "客户方",
    "我不接受，有本事你们去告我。",
    "text",
  );
  insertComm.run(
    ticket2Id,
    "director",
    "赵明远",
    "主任级专员",
    "已审核升级申请，同意对接市总工会法律援助中心。同时启动困难家政人员帮扶基金（WEL-001）的申请通道。",
    "text",
  );

  const ticket3Id = insertTicket.run(
    "TK202406003",
    workerIds[1],
    "contract_dispute",
    "中介公司未按合同承诺安排工作克扣押金",
    "2024年2月与杭州XX家政中介签订服务合同，缴纳3000元押金，合同承诺月均安排25天以上育儿嫂单。但3个多月仅安排了12天工作，提出退押金被拒。中介说我中途拒绝单子算违约。",
    "mediated",
    specialistIds[3],
    "杭州优家家政服务有限公司",
    "0571-88889999",
    "杭州优家家政服务有限公司",
    "agreed",
    "经调解，中介公司同意全额退还押金3000元，并额外补偿误工损失1000元。双方解除合作合同。",
    null,
    null,
    null,
    "双方签订调解协议，款项当场结清",
    "2024-05-20 10:00:00",
    "2024-05-20 11:00:00",
    "2024-06-05 15:30:00",
    null,
    "2024-06-05 16:00:00",
  ).lastInsertRowid;

  insertLog.run(
    ticket3Id,
    "create",
    null,
    "pending",
    "worker",
    workerIds[1],
    "李秀英",
    "提交合同纠纷诉求工单",
  );
  insertLog.run(
    ticket3Id,
    "accept",
    "pending",
    "mediating",
    "specialist",
    specialistIds[3],
    "李文静",
    "分派至合同纠纷组李文静受理",
  );
  insertLog.run(
    ticket3Id,
    "mediate",
    "mediating",
    "mediated",
    "specialist",
    specialistIds[3],
    "李文静",
    "双方达成调解协议，款项结清",
  );
  insertLog.run(
    ticket3Id,
    "close",
    "mediated",
    "closed",
    "specialist",
    specialistIds[3],
    "李文静",
    "工单办结",
  );
  insertComm.run(
    ticket3Id,
    "worker",
    "李秀英",
    "家政人员",
    "我合同签的是每月保底25天，结果三个月加起来才12天。我要求退押金，他们说我拒单，问题是他们给的单子离我家太远，要2小时路程。",
    "text",
  );
  insertComm.run(
    ticket3Id,
    "specialist",
    "李文静",
    "权益专员",
    '收到您的合同副本，请问合同中关于"拒绝接单"的具体条款如何约定？有无约定派单的合理范围？',
    "text",
  );
  insertComm.run(
    ticket3Id,
    "worker",
    "李秀英",
    "家政人员",
    '合同里只写了"合理拒单不影响考核"，没写距离。我家住拱墅区，他们给我派到萧山区临浦，真的太远了。',
    "text",
  );
  insertComm.run(
    ticket3Id,
    "client",
    "王经理",
    "中介公司代表",
    "我们的派单范围是全市的，合同里没限制区域。李阿姨这种挑单的行为影响了我们的正常运营。",
    "text",
  );
  insertComm.run(
    ticket3Id,
    "specialist",
    "李文静",
    "权益专员",
    '根据《消费者权益保护法》和《浙江省家政服务条例》，格式条款中排除对方主要权利的内容无效。合同未约定合理派单范围，单方认定其"违约"依据不足。此外，贵司未达到合同承诺的月均25天派单量，已构成违约。建议协商解决。',
    "text",
  );
  insertComm.run(
    ticket3Id,
    "client",
    "王经理",
    "中介公司代表",
    "那我们协商一下吧，退押金3000，再补1000元。希望以后还能合作。",
    "text",
  );
  insertComm.run(
    ticket3Id,
    "worker",
    "李秀英",
    "家政人员",
    "好的，我同意这个方案。谢谢李律师帮我调解。",
    "text",
  );

  const ticket4Id = insertTicket.run(
    "TK202406004",
    workerIds[2],
    "complaint_appeal",
    "客户投诉我损坏物品要求不合理赔偿，申诉维权",
    "在雇主家做日常保洁时，雇主称我拖地时碰倒了一个花瓶，要求赔偿5000元。但花瓶是雇主自己放在过道边缘的，而且我正常拖地带倒时它自己倒的，我不认为我需要赔那么多。花瓶看起来就是普通的，不可能值5000。",
    "mediated",
    specialistIds[4],
    "蒋先生",
    "13805710004",
    "个人家庭雇主",
    "partially_agreed",
    "经调解，双方共同认定花瓶市场价值约800元，家政人员承担30%责任即240元，从当月服务费中抵扣。",
    null,
    null,
    null,
    "双方对调解结果无异议，按协议执行",
    "2024-06-08 09:15:00",
    "2024-06-08 10:00:00",
    "2024-06-12 14:00:00",
    null,
    "2024-06-12 14:30:00",
  ).lastInsertRowid;

  insertLog.run(
    ticket4Id,
    "create",
    null,
    "pending",
    "worker",
    workerIds[2],
    "王美华",
    "提交客户投诉申诉工单",
  );
  insertLog.run(
    ticket4Id,
    "accept",
    "pending",
    "mediating",
    "specialist",
    specialistIds[4],
    "周雨婷",
    "分派至投诉申诉组周雨婷受理",
  );
  insertLog.run(
    ticket4Id,
    "mediate",
    "mediating",
    "mediated",
    "specialist",
    specialistIds[4],
    "周雨婷",
    "调解达成一致，双方按比例分担损失",
  );
  insertLog.run(
    ticket4Id,
    "close",
    "mediated",
    "closed",
    "specialist",
    specialistIds[4],
    "周雨婷",
    "工单办结",
  );
  insertComm.run(
    ticket4Id,
    "worker",
    "王美华",
    "家政人员",
    "我正常拖地，拖把都没碰到花瓶，就是带了一下风，花瓶就倒了。花瓶放在走廊拐角，本来就很危险。他说那是古董青花瓷，我看就是淘宝货。",
    "text",
  );
  insertComm.run(
    ticket4Id,
    "client",
    "蒋先生",
    "客户方",
    "那花瓶是我朋友送的，说值5000多。放那好几年了都没事，她一来就倒了，不是她碰的是谁？",
    "text",
  );
  insertComm.run(
    ticket4Id,
    "specialist",
    "周雨婷",
    "权益专员",
    "建议双方各让一步。首先花瓶放置位置在通行过道边缘，存在安全隐患，雇主方有一定责任；其次家政人员作业时应尽到谨慎注意义务。另外，如对价值有异议，可共同委托第三方评估或参照同类商品市场价。",
    "text",
  );
  insertComm.run(
    ticket4Id,
    "client",
    "蒋先生",
    "客户方",
    "好吧我说实话，花瓶是朋友送的乔迁礼，也就七八百块。那就赔个成本价吧。",
    "text",
  );
  insertComm.run(
    ticket4Id,
    "specialist",
    "周雨婷",
    "权益专员",
    "花瓶按800元认定，双方都有一定责任，建议家政人员承担30%即240元。您双方是否接受？",
    "text",
  );
  insertComm.run(
    ticket4Id,
    "worker",
    "王美华",
    "家政人员",
    "我接受，240元从我这个月工资里扣就行。",
    "text",
  );
  insertComm.run(
    ticket4Id,
    "client",
    "蒋先生",
    "客户方",
    "行，就这么办。",
    "text",
  );

  const ticket5Id = insertTicket.run(
    "TK202406005",
    workerIds[5],
    "unpaid_wages",
    "公司拖欠3个月工资共12000元",
    "在XX家政公司驻场做月嫂，公司3月、4月、5月的工资一直没发，每次问都说客户没打款，让等等。现在我家里急用钱，实在等不了了。",
    "pending",
    null,
    "杭州馨悦母婴护理有限公司",
    "0571-87776666",
    "杭州馨悦母婴护理有限公司",
    null,
    null,
    null,
    null,
    null,
    null,
    "2024-06-15 16:45:00",
    null,
    null,
    null,
    null,
  ).lastInsertRowid;

  insertLog.run(
    ticket5Id,
    "create",
    null,
    "pending",
    "worker",
    workerIds[5],
    "刘玉琴",
    "提交欠薪诉求工单，待分派专员",
  );
  insertComm.run(
    ticket5Id,
    "worker",
    "刘玉琴",
    "家政人员",
    "我3月、4月、5月三个月都在公司派的单子上做，工资条都给我开了，就是不打钱。我儿子马上要交学费，真的急死了。",
    "text",
  );
  insertComm.run(
    ticket5Id,
    "worker",
    "刘玉琴",
    "家政人员",
    "三个月工资条已拍照上传，一共是12350元，请帮我催催。",
    "image",
  );

  const ticket6Id = insertTicket.run(
    "TK202405001",
    workerIds[3],
    "work_injury",
    "做家务扭伤腰部，保险理赔已办结",
    "4月中旬在客户家搬重物时扭伤腰部，医疗费用约3200元。已通过服务中心购买的意外伤害保险理赔。",
    "closed",
    specialistIds[6],
    "许女士",
    "13805710005",
    "个人家庭雇主",
    "insurance_claimed",
    "意外伤害保险理赔金额2850元，剩余350元由雇主方承担。",
    null,
    null,
    "INS-001意外伤害保险",
    "理赔款项已到账，双方无异议",
    "2024-04-18 13:00:00",
    "2024-04-18 14:00:00",
    "2024-04-28 10:00:00",
    null,
    "2024-04-28 11:00:00",
  ).lastInsertRowid;

  insertLog.run(
    ticket6Id,
    "create",
    null,
    "pending",
    "worker",
    workerIds[3],
    "赵秀兰",
    "提交工伤诉求工单",
  );
  insertLog.run(
    ticket6Id,
    "accept",
    "pending",
    "mediating",
    "specialist",
    specialistIds[6],
    "冯雪梅",
    "分派至工伤组冯雪梅受理",
  );
  insertLog.run(
    ticket6Id,
    "mediate",
    "mediating",
    "mediated",
    "specialist",
    specialistIds[6],
    "冯雪梅",
    "保险理赔完成，调解成功",
  );
  insertLog.run(
    ticket6Id,
    "close",
    "mediated",
    "closed",
    "specialist",
    specialistIds[6],
    "冯雪梅",
    "工单办结",
  );

  const ticket7Id = insertTicket.run(
    "TK202406006",
    workerIds[6],
    "contract_dispute",
    "客户单方面解除合同拒绝支付违约金",
    "签订了半年育儿嫂服务合同，刚做了2个月客户说自己妈妈来帮忙不用了，要终止合同但不肯付合同约定的2000元违约金。",
    "mediating",
    specialistIds[7],
    "何女士",
    "13805710006",
    "个人家庭雇主",
    null,
    null,
    null,
    null,
    null,
    null,
    "2024-06-12 11:30:00",
    "2024-06-12 14:00:00",
    null,
    null,
    null,
  ).lastInsertRowid;

  insertLog.run(
    ticket7Id,
    "create",
    null,
    "pending",
    "worker",
    workerIds[6],
    "周桂兰",
    "提交合同纠纷诉求工单",
  );
  insertLog.run(
    ticket7Id,
    "accept",
    "pending",
    "mediating",
    "specialist",
    specialistIds[7],
    "陈志刚",
    "分派至合同纠纷组陈志刚受理",
  );
  insertComm.run(
    ticket7Id,
    "worker",
    "周桂兰",
    "家政人员",
    "合同明确写了任何一方提前终止要付2000违约金。我把单子都推了来做这个长单，现在突然不要了，我损失很大。",
    "text",
  );
  insertComm.run(
    ticket7Id,
    "client",
    "何女士",
    "客户方",
    "我妈确实来帮忙了，属于不可抗力吧？我都提前一周说了，做人不能这么较真。",
    "text",
  );

  console.log("种子数据初始化完成");
  console.log(`  - 家政人员: ${workers.length}人`);
  console.log(`  - 权益专员: ${specialistsInfo.length + 1}人（含主任1人）`);
  console.log(`  - 帮扶政策: ${policies.length}项`);
  console.log(`  - 政策登记: ${workerPolicyData.length}条`);
  console.log(`  - 政策申领: ${claims.length}条`);
  console.log(`  - 工单数据: 7条（在办3条+已办结4条）`);
}

function initDatabase() {
  console.log("开始初始化数据库...");
  createTables();
  seedData();
  console.log("数据库初始化完成！");
}

if (require.main === module) {
  initDatabase();
  db.close();
}

module.exports = { createTables, seedData, initDatabase };
