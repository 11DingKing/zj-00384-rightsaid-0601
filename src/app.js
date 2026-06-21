const express = require("express");
const cors = require("cors");
const bodyParser = require("body-parser");
const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json({ limit: "10mb" }));
app.use(bodyParser.urlencoded({ extended: true, limit: "10mb" }));

const dbDir = path.join(__dirname, "..", "data");
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}
const dbPath = path.join(dbDir, "rights_ticket_system.db");
if (!fs.existsSync(dbPath)) {
  console.log("数据库文件不存在，正在初始化...");
  const { initDatabase } = require("./database/init");
  initDatabase();
}

const ticketsRouter = require("./routes/tickets");
const welfareRouter = require("./routes/welfare");
const statisticsRouter = require("./routes/statistics");
const baseRouter = require("./routes/base");
const mediationRouter = require("./routes/mediation");
const followupRouter = require("./routes/followup");

app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`);
  next();
});

app.get("/", (req, res) => {
  res.json({
    name: "家政人员权益保障工单系统",
    version: "1.0.0",
    description: "服务中心家政人员权益保障后端工单管理系统",
    status: "running",
    endpoints: {
      workers: "GET /api/workers - 家政人员列表",
      specialists: "GET /api/specialists - 权益专员列表",
      tickets: "GET /api/tickets - 工单列表",
      welfare_policies: "GET /api/welfare/policies - 帮扶政策列表",
      claims: "GET /api/welfare/claims - 政策申领列表",
      dashboard: "GET /api/statistics/dashboard - 综合数据仪表盘",
      summary: "GET /api/statistics/summary - 核心统计汇总",
      ticket_meta: "GET /api/tickets/meta - 工单类型/状态元数据",
    },
  });
});

app.get("/health", (req, res) => {
  try {
    const db = new Database(dbPath);
    const tickets = db.prepare("SELECT COUNT(*) as c FROM tickets").get().c;
    const workers = db
      .prepare("SELECT COUNT(*) as c FROM domestic_workers")
      .get().c;
    const mediationRecords = db
      .prepare("SELECT COUNT(*) as c FROM mediation_records")
      .get().c;
    const followupPlans = db
      .prepare("SELECT COUNT(*) as c FROM followup_plans")
      .get().c;
    const reminders = db.prepare("SELECT COUNT(*) as c FROM reminders").get().c;
    db.close();
    res.json({
      status: "healthy",
      timestamp: new Date().toISOString(),
      database: {
        exists: true,
        path: dbPath,
        workers_count: workers,
        tickets_count: tickets,
        mediation_records_count: mediationRecords,
        followup_plans_count: followupPlans,
        reminders_count: reminders,
      },
    });
  } catch (e) {
    res.status(500).json({ status: "unhealthy", error: e.message });
  }
});

app.use("/api/tickets", ticketsRouter);
app.use("/api/welfare", welfareRouter);
app.use("/api/statistics", statisticsRouter);
app.use("/api/mediation", mediationRouter);
app.use("/api/followup", followupRouter);
app.use("/api", baseRouter);

app.use((err, req, res, next) => {
  console.error("Unhandled error:", err);
  res.status(500).json({
    code: 500,
    message: "服务器内部错误",
    error: process.env.NODE_ENV === "development" ? err.message : undefined,
    data: null,
  });
});

app.use((req, res) => {
  res.status(404).json({
    code: 404,
    message: `接口不存在: ${req.method} ${req.originalUrl}`,
    data: null,
  });
});

app.listen(PORT, () => {
  console.log("");
  console.log("=".repeat(60));
  console.log("   家政人员权益保障工单系统");
  console.log("   Domestic Worker Rights Protection Ticket System");
  console.log("=".repeat(60));
  console.log(`   服务地址: http://localhost:${PORT}`);
  console.log(`   健康检查: http://localhost:${PORT}/health`);
  console.log(`   API 文档预览: http://localhost:${PORT}/`);
  console.log("=".repeat(60));
  console.log("");
  console.log("   主要模块:");
  console.log("   · 工单管理      /api/tickets");
  console.log("   · 关爱帮扶      /api/welfare");
  console.log("   · 统计报表      /api/statistics");
  console.log("   · 基础数据      /api/workers, /api/specialists");
  console.log("");
});

module.exports = app;
