#!/usr/bin/env node
import fs from 'node:fs';import vm from 'node:vm';import path from 'node:path';import os from 'node:os';import zlib from 'node:zlib';import crypto from 'node:crypto';import ts from 'typescript';import * as XLSX from 'xlsx';import assert from 'node:assert/strict';
import {parse,nodes,one,declarations,H} from '../upload-manage-20261119/build-support.mjs';
const candidate=process.argv[2],original=process.argv[3];assert(candidate&&original);
const s=fs.readFileSync(candidate,'utf8'),ast=parse(s);
const checked=one(nodes(ast,n=>ts.isFunctionDeclaration(n)&&n.name?.text==='checkedXlsx'&&!ts.isFunctionDeclaration(n.parent.parent)),'outer checked');
const decls=declarations(checked.parent);const names=['ROOT','MAX_BYTES','MAX_INFLATED','MAX_ENTRIES','MAX_RATIO','MAX_SHEETS','MAX_ROWS','MAX_TOTAL_ROWS','MAX_COLS','MAX_CELLS','MAX_TEXT','MAX_MANIFEST','LOCATOR','MIME','CFB_MAGIC','CRC_TABLE','reject','hash','utf8','filename','decodeBase64','crc32','extraFields','checkedZip','xml','unescapeXml','attrs','address','checkRange','checkedXlsx','checkedXls','rowEvidence','workbookManifest','csvManifest','inspectCustomerUploadFile'];
const pieces=names.map(name=>{const n=one(decls.filter(n=>n.name?.getText(ast)===name),'storage '+name);return ts.isVariableDeclaration(n)?'const '+n.getText(ast)+';':n.getText(ast)});
const cls=one(nodes(ast,n=>ts.isClassDeclaration(n)&&n.name?.text==='__inventoryUploadFileValidationError20261201'),'shared class').getText(ast);
const context=vm.createContext({Buffer,TextDecoder,console,__backendNativeBinding_016:crypto.createHash,__backendNativeBinding_019:path,__backendNativeBinding_020:os,__backendNativeBinding_021:zlib.inflateRawSync,__backendNativeBinding_022:XLSX});
vm.runInContext(cls+'\n'+pieces.join('\n')+'\nthis.inspect=inspectCustomerUploadFile;this.validationError=__inventoryUploadFileValidationError20261201;',context);
const b=fs.readFileSync(original),input={fileName:path.basename(original),mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',base64:b.toString('base64')};
const out=context.inspect(input);assert(out.bytes.equals(b));assert.equal(out.sha256,H(b));assert.equal(out.manifest.sheets.length,4);assert.equal(out.manifest.sheets.reduce((n,s)=>n+s.rows.filter(r=>r.rowNumber>1).length,0),477);
const formulas=out.manifest.sheets.flatMap(s=>s.rows).flatMap(r=>JSON.parse(r.originalContent).evidence).filter(c=>c.formulaPresent);assert.equal(formulas.length,954);assert(formulas.every(c=>c.value!==null));
assert.throws(()=>context.inspect({...input,mimeType:'wrong'}),e=>e instanceof context.validationError);
console.log(JSON.stringify({status:'NATIVE_ACTUAL_ORIGINAL_PASS',bytes:b.length,sha256:out.sha256,sheets:out.manifest.sheets.map(s=>({name:s.sheetName,rows:s.rows.length-1})),formulaCaches:formulas.length,noServerStarted:true,noDatabaseWrites:true},null,2));
