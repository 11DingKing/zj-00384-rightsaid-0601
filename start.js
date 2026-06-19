process.env.PORT = 3008;
const path = require("path");
process.chdir(path.resolve(__dirname));
require("./src/app.js");
