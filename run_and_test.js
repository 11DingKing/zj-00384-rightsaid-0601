const { spawn, exec } = require("child_process");
const path = require("path");
const http = require("http");

process.chdir(path.resolve(__dirname));

console.log("启动服务...");
const proc = spawn("node", ["start.js"], {
  stdio: ["pipe", "pipe", "pipe"],
  cwd: path.resolve(__dirname),
});

let started = false;
proc.stdout.on("data", (d) => {
  const s = d.toString();
  process.stdout.write(s);
  if (s.includes("服务地址") && !started) {
    started = true;
    setTimeout(runTests, 800);
  }
});
proc.stderr.on("data", (d) => process.stderr.write(d.toString()));
proc.on("close", (code) => console.log("服务退出:", code));

function runTests() {
  console.log("\n\n########## 运行 API 测试 ##########\n");
  exec(
    "node _api_test.js",
    { cwd: __dirname, maxBuffer: 1024 * 1024 * 10 },
    (err, stdout, stderr) => {
      if (err) process.stderr.write(stderr);
      process.stdout.write(stdout);
      console.log("\n========== 测试完成 ==========");
      console.log("服务仍在后台运行，访问: http://localhost:3008/");
      process.exit(0);
    },
  );
}

setTimeout(() => {
  if (!started) {
    console.log("超时未检测到服务启动，直接运行测试...");
    runTests();
  }
}, 10000);
