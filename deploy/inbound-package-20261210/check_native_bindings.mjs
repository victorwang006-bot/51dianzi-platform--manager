import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { fileURLToPath } from "node:url";
const required = new Set(["d", "Xn", "Yn", "Kn", "Ue", "Hn", "Oe", "Qn", "jr", "p", "qr", "Xr", "Vn", "Yr", "Gt", "Ot", "Kr", "be", "Qr", "Hr", "Vr", "Wr", "Zt", "Jr", "Gr", "Zr", "en", "ea", "rn", "mr", "yo", "Nt", "Be", "lr", "__piLive", "__ip_figures", "__ip_totalError", "__ip_convert"]);
export function checkNativeBindings(source) {
  const name = "/native-bindings.js", options = { allowJs: true, checkJs: false, noEmit: true, target: ts.ScriptTarget.ES2020, noResolve: true, noLib: true };
  const host = ts.createCompilerHost(options), originalGet = host.getSourceFile.bind(host);
  host.getSourceFile = (file, language, error, fresh) => file === name ? ts.createSourceFile(name, source, language, true, ts.ScriptKind.JS) : originalGet(file, language, error, fresh);
  const program = ts.createProgram([name], options, host), checker = program.getTypeChecker(), ast = program.getSourceFile(name);
  const result = {}, unresolved = [];
  function check(n, wrapper) {
    if (ts.isIdentifier(n) && required.has(n.text) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) {
      const symbol = checker.getSymbolAtLocation(n);
      if (!symbol?.declarations?.length) unresolved.push({ wrapper, name: n.text, position: n.pos });
      else result[wrapper + ":" + n.text] = symbol.declarations.map(d => ({ name: d.name?.getText(ast) || d.kind, position: d.pos }));
    }
    ts.forEachChild(n, c => check(c, wrapper));
  }
  function walk(n) {
    if (ts.isFunctionDeclaration(n) && ["go", "__i2_Dialog"].includes(n.name?.text) && n.getText(ast).includes("__ip_")) check(n, n.name.text);
    else ts.forEachChild(n, walk);
  }
  walk(ast);
  if (unresolved.length) throw new Error("Unresolved native aliases: " + JSON.stringify(unresolved));
  if (Object.keys(result).length < 30) throw new Error("Native alias check did not inspect both wrappers");
  return result;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = checkNativeBindings(fs.readFileSync(process.argv[2], "utf8"));
  console.log(JSON.stringify({ status: "all-required-aliases-lexically-bound", bindings: result }, null, 2));
}
