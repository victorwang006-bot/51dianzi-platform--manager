#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { HERE, OUT, REPO, OLD, gate, save, sha, mainGuard } from './common.mjs';
export async function main() {
  const inspect=process.argv.includes('--inspect');
  if(!inspect)gate();
  const flag=inspect?'--inspect':'--sources-ready',env={...process.env,RELEASE_OUT_DIR:OUT};
  for(const file of ['build_backend.mjs','build_frontend.mjs'])execFileSync(process.execPath,[path.join(HERE,file),flag],{cwd:REPO,env,stdio:'inherit'});
  if(inspect)return;
  const backend=JSON.parse(fs.readFileSync(path.join(OUT,'backend-manifest.json'))),frontend=JSON.parse(fs.readFileSync(path.join(OUT,'frontend-manifest.json')));
  for(const [file,expected]of [['front-index.js',backend.newFrontSha256],['admin-index.js',backend.newAdminSha256],['admin-index.html',frontend.newHtmlSha256],[frontend.newBwpName,frontend.newBwpSha256],[backend.runtimeName,backend.runtimeSha256]])assert.equal(sha(fs.readFileSync(path.join(OUT,file))),expected,'Final artifact hash mismatch: '+file);
  for(const r of [...backend.sourceHashes,...frontend.runtimes.flatMap(r=>r.sourceHashes)])assert.equal(sha(fs.readFileSync(r.file)),r.sha256,'Sources changed between backend and UI final build: '+r.file);
  const artifacts=['front-index.js','admin-index.js','admin-index.html',frontend.newBwpName,backend.runtimeName].map(file=>({file,path:path.join(OUT,file),sha256:sha(fs.readFileSync(path.join(OUT,file))),bytes:fs.statSync(path.join(OUT,file)).size}));
  const manifest={releaseId:'inbound-document-20261211',builtAtUtc:new Date().toISOString(),formalBaseline:OLD,outputDirectory:OUT,oldFrontSha256:backend.oldFrontSha256,newFrontSha256:backend.newFrontSha256,oldAdminSha256:backend.oldAdminSha256,newAdminSha256:backend.newAdminSha256,oldHtmlSha256:frontend.oldHtmlSha256,newHtmlSha256:frontend.newHtmlSha256,oldBwpName:frontend.oldBwpName,newBwpName:frontend.newBwpName,oldBwpSha256:frontend.oldBwpSha256,newBwpSha256:frontend.newBwpSha256,oldRuntimeName:backend.oldRuntimeName,newRuntimeName:backend.runtimeName,runtimeSha256:backend.runtimeSha256,backendNativeMap:backend.newNativeMap,additionalNativeRequirements:backend.additionalNativeRequirements,frontendNativeMap:frontend.nativeBridges,runtimeExports:backend.runtimeExports,artifacts,proofs:{backend:backend.proofs,frontend:frontend.proofs},sourceStabilityAcrossFinalBuild:true,noSSHDeploymentCommit:true,uiBrowserAcceptanceNotPerformed:true};
  save('manifest.json',manifest);console.log('INBOUND_DOCUMENT_RELEASE_LOCAL_BUILD_PASS',JSON.stringify({manifest:path.join(OUT,'manifest.json'),artifacts}));
}
mainGuard(import.meta.url,main);
