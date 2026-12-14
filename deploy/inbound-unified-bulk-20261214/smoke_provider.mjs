import assert from 'node:assert/strict';
import vm from 'node:vm';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { createTRPCReact } from '@trpc/react-query';
import { observable } from '@trpc/server/observable';
import { getUntypedClient } from '@trpc/client';
import { sha } from '../inbound-editor-clarity-20261211/common.mjs';
import { z } from 'zod';

function snapshotObject(bindings) {
  const objects = {};
  for (const [expression, value] of Object.entries(bindings)) {
    const m = expression.match(/^__csLive\[("[\s\S]*")\]$/);
    if (m) objects[JSON.parse(m[1])] = value;
  }
  return objects;
}

/** No login, no invented authenticated principal, no RPC or production writes. */
export async function smokeProvider(build, native, kind, embeddedBulkBuild = null) {
  assert(kind === 'editor' || kind === 'bulk', 'Only editor and bulk smoke kinds supported');
  const nativeTrpc = createTRPCReact();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const requests = [];
  const trpcClient = nativeTrpc.createClient({
    links: [
      () => ({ op }) =>
        observable(observer => {
          requests.push(op.path);
          observer.error(new Error('No-network native-provider smoke forbids all RPC'));
          return () => {};
        }),
    ],
  });
  let compiledQueryClient;
  let compiledTrpcClient;
  const compiledTrpc = new Proxy(nativeTrpc, {
    get(target, key) {
      if (key === 'useUtils' || key === 'useContext') {
        return (...args) => {
          compiledQueryClient = useQueryClient();
          const utils = target[key](...args);
          compiledTrpcClient = utils.client;
          return utils;
        };
      }
      return target[key];
    },
  });
  const inertComponent = props => React.createElement('div', null, props?.children);
  const bindings = {};
  const hooks = [];
  for (const dep of [...build.dependencies, ...(embeddedBulkBuild?.dependencies ?? [])]) {
    if (dep.dynamicExternal) continue;
    for (const e of dep.exports) {
      let value;
      if (dep.importPath === 'react') continue;
      if (e.name === 'trpc') value = compiledTrpc;
      else if (dep.importPath === 'zod' && e.name === 'z') value = z;
      else if (e.name === 'useAdminNewInformationContextRows') value = () => ({ getRow: () => ({ ref: () => {}, isNew: false }), hasNew: false });
      else if (e.name === 'useBusinessScope') value = () => ({ frontUser: { id: 0 }, merchantId: null, staffPrincipal: { status: 'pending' }, storageScope: '', contextVerification: { state: 'unverified', identity: '', authorizationVersion: 0 }, onAuthorizationError: () => {} });
      else if (e.name === 'useCompanyStockScope') value = () => ({ ready: false, identity: '', actorUserId: null });
      else if (e.name === 'businessStorageScope') value = () => '';
      else if (e.name === 'useLocation') value = () => ['/inbound', () => {}];
      else if (e.name === 'toast') value = { success: () => {}, error: () => {}, info: () => {} };
      else if (/^(?:defaultProcurementBuyer|selectedProcurementBuyer|readProcurementBuyerScope|attachImportedProcurementBuyer)$/.test(e.name)) value = () => null;
      else if (/^(?:procurementBuyerOptionLabel|procurementBuyerDraftError)$/.test(e.name)) value = () => '';
      else value = inertComponent;
      bindings[e.native] = value;
    }
  }
  const cs = snapshotObject(bindings);
  const pi = {
    React,
    CustomerCreateForm: inertComponent,
    uiDialog: inertComponent,
    uiDialogContent: inertComponent,
    uiDialogHeader: inertComponent,
    uiDialogTitle: inertComponent,
  };
  const context = {
    console,
    React,
    __csLive: cs,
    __piLive: pi,
    Set,
    Map,
    BigInt,
    Date,
    Math,
    Intl,
    URL,
    URLSearchParams,
    Promise,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Error,
    RegExp,
    Symbol,
    globalThis: { crypto: { randomUUID: () => 'no-session-smoke-request' } },
    setTimeout,
    clearTimeout,
  };
  for (const [expression, value] of Object.entries(bindings)) {
    if (/^[A-Za-z_$][\w$]*$/.test(expression)) context[expression] = value;
  }
  context[native.bridge.React] = React;
  context[native.bridge.trpc] = compiledTrpc;
  context.__iec12_React = React;
  const moduleName = kind === 'editor' ? '__iec12_editorModule' : '__iec12_bulkModule';
  vm.createContext(context);
  vm.runInContext((embeddedBulkBuild?.code ?? "") + build.code + `\nthis.__canonical = ${moduleName}; this.__embeddedBulk = typeof __iec12_bulkModule === "undefined" ? null : __iec12_bulkModule.BulkInboundForm;`, context, { timeout: 15000 });
  const canonical = context.__canonical;
  const Component = kind === 'editor' ? canonical.InboundOrderEditor : canonical.BulkInboundForm;
  assert.equal(typeof Component, 'function', 'Canonical factory must produce actual source component');

  let seenQueryClient;
  let seenTrpcClient;
  function Probe() {
    seenQueryClient = useQueryClient();
    seenTrpcClient = nativeTrpc.useContext().client;
    hooks.push('real-useQueryClient', 'real-native-trpc-useContext');
    return React.createElement('span', null, 'same-provider');
  }
  const tree = React.createElement(
    QueryClientProvider,
    { client },
    React.createElement(nativeTrpc.Provider, { client: trpcClient, queryClient: client }, React.createElement(Probe)),
  );
  const html = renderToString(tree);
  assert(html.includes('same-provider'));
  assert.strictEqual(seenQueryClient, client);
  assert.strictEqual(getUntypedClient(seenTrpcClient), getUntypedClient(trpcClient));

  let sourceRendered = false;
  let sourceRenderError;
  try {
    const props =
      kind === 'editor'
        ? {
            enabled: false,
            form: {
              status: 'in_transit',
              partNumber: '',
              brand: '',
              qty: '',
              unitCost: '',
              pricingMode: 'package',
              packageTotalCost: '',
              unitCostBasis: 'CNY_TAX_EXCLUDED',
              taxRate: '0',
              prodYear: '2026',
              supplierName: '',
              supplierContact: '',
              supplierPhone: '',
              buyerUserId: '',
              packageType: '',
              lotNumber: '',
              supplierOrderNo: '',
              inboundDate: '',
              operator: '',
              location: '',
              note: '',
              photos: [],
              paymentMode: 'unpaid',
              paymentPercent: '50',
              paymentAmount: '',
              paymentDate: '',
              paymentNote: '',
            },
            setForm: () => {},
            onClose: () => {},
            onDone: () => {},
            busy: false,
            buyerScope: null,
            draft: {
              documents: [],
              uploads: [],
              busy: false,
              blocked: false,
              documentsOnly: false,
              isBlocked: () => false,
              isDocumentsOnly: () => false,
              reset: () => {},
              setDocuments: () => {},
              remove: () => {},
            },
          }
        : {
            buyerScope: null,
            defaultSupplierName: '',
            onSuccess: () => {},
            documentEnabled: false,
            documentOwnerScope: '',
            documentResponseFence: '',
          };
    if (kind === 'editor' && embeddedBulkBuild) {
      assert.equal(typeof context.__embeddedBulk, 'function');
      props.importer = React.createElement(context.__embeddedBulk, { buyerScope: null, documentEnabled: false, onSuccess: () => {} });
    }
    const rendered = renderToString(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(nativeTrpc.Provider, { client: trpcClient, queryClient: client }, React.createElement(Component, props)),
      ),
    );
    sourceRendered = typeof rendered === 'string' && rendered.length > 0;
    if (embeddedBulkBuild) {
      assert.equal((rendered.match(/data-testid="inbound-bulk-form"/g) || []).length, 1, 'Actual compiled parent must render actual Bulk once');
      assert.equal((rendered.match(/aria-label="税率"/g) || []).length, 1, 'Only one common tax setting');
      assert(!rendered.includes('aria-label="物料1 料号/型号"'), 'Old duplicate manual table must be absent');
      assert(rendered.includes('填充空白库位') && rendered.includes('应用选中行'), 'Actual compiled bulk location controls must render');
    }
  } catch (error) {
    sourceRenderError = error.message;
  }
  client.clear();
  assert.equal(sourceRendered, true, 'Actual canonical component failed SSR: ' + (sourceRenderError ?? kind));
  assert.equal(requests.length, 0, 'Disabled smoke must perform no RPC');
  assert.strictEqual(compiledQueryClient, client, 'Actual canonical component did not call the same real QueryClient provider');
  assert(compiledTrpcClient, 'Actual canonical component never reached native useUtils/useContext');
  assert.strictEqual(
    getUntypedClient(compiledTrpcClient),
    getUntypedClient(trpcClient),
    'Actual canonical component did not call the same real tRPC provider',
  );
  return {
    kind,
    compiledParentAndBulkIntegrated: !!embeddedBulkBuild,
    pass: true,
    factorySha256: sha(build.code),
    realReactVersion: React.version,
    realQueryClient: true,
    sameProviderStrictIdentity: true,
    canonicalComponentReachedRealProvider: true,
    actualCanonicalComponentRendered: sourceRendered,
    sourceRenderError,
    networkRequests: requests,
    authenticatedSessionCreated: false,
    productionWrites: false,
    checks: hooks,
    limitation:
      'SSR provider-identity smoke only; absent login intentionally prevents authenticated page validation. No browser visual/interaction/login validation; provider expressions proven against current native AST',
  };
}
