import assert from 'node:assert/strict';
import vm from 'node:vm';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { createTRPCReact } from '@trpc/react-query';
import { observable } from '@trpc/server/observable';
import { getUntypedClient } from '@trpc/client';
import { sha } from '../orders-reliability-20261211/native_analysis.mjs';
import { z } from 'zod';

function snapshotObject(bindings) {
  const objects = {};
  for (const [expression, value] of Object.entries(bindings)) {
    const m = expression.match(/^__csLive\[("[\s\S]*")\]$/);
    if (m) objects[JSON.parse(m[1])] = value;
  }
  return objects;
}

export async function smokeProvider(build, native, kind) {
  assert(['list', 'editor', 'bulk'].includes(kind), 'Unsupported smoke kind: ' + kind);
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
  for (const dep of build.dependencies) {
    if (dep.dynamicExternal) continue;
    for (const e of dep.exports) {
      let value;
      if (dep.importPath === 'react') continue;
      if (e.name === 'trpc') value = compiledTrpc;
      else if(e.name === 'useAuth') value=()=>({user:null,isAuthenticated:false,loading:false});
      else if (dep.importPath === 'zod' && e.name === 'z') value = z;
      else if (e.name === 'useAdminNewInformationContextRows') value = () => ({ query: {isError:false,isFetching:false}, getRow: () => ({ ref: () => {}, isNew: false }), hasNew: false, retryDisplayed: () => {} });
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
  const pi = { React, CustomerCreateForm: inertComponent, uiDialog: inertComponent, uiDialogContent: inertComponent, uiDialogHeader: inertComponent, uiDialogTitle: inertComponent };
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
  context.__ill12_React = React;
  context.__or11_React = React;
  vm.createContext(context);
  vm.runInContext(build.code + `\nthis.__canonical = ${build.moduleName};`, context, { timeout: 15000 });
  const Component = context.__canonical[build.exportName];
  assert.equal(typeof Component, 'function', 'Canonical factory must produce component for ' + kind);

  const props =
    kind === 'list'
      ? {}
      : kind === 'editor'
        ? {
            enabled: false,
            form: {
              status: 'in_transit', partNumber: '', brand: '', qty: '', unitCost: '', pricingMode: 'package', packageTotalCost: '',
              unitCostBasis: 'CNY_TAX_EXCLUDED', taxRate: '0', prodYear: '2026', supplierName: '', supplierContact: '', supplierPhone: '',
              buyerUserId: '', packageType: '', lotNumber: '', supplierOrderNo: '', inboundDate: '', operator: '', location: '', note: '',
              photos: [], paymentMode: 'unpaid', paymentPercent: '50', paymentAmount: '', paymentDate: '', paymentNote: '',
            },
            setForm: () => {},
            onClose: () => {},
            onDone: () => {},
            busy: false,
            buyerScope: null,
            draft: {
              documents: [], uploads: [], busy: false, blocked: false, documentsOnly: false,
              isBlocked: () => false, isDocumentsOnly: () => false, reset: () => {}, setDocuments: () => {}, remove: () => {},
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

  let sourceRendered = false;
  let sourceRenderError;
  try {
    const rendered = renderToString(
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(nativeTrpc.Provider, { client: trpcClient, queryClient: client }, React.createElement(Component, props)),
      ),
    );
    sourceRendered = typeof rendered === 'string' && rendered.length > 0;
  } catch (error) {
    sourceRenderError = error.message;
  }
  client.clear();
  assert.equal(sourceRendered, true, 'Actual component failed SSR: ' + (sourceRenderError ?? kind));
  assert.equal(requests.length, 0, 'Disabled smoke must perform no RPC');
  assert.strictEqual(compiledQueryClient, client, 'Actual canonical component did not call the same real QueryClient provider');
  assert(compiledTrpcClient, 'Actual canonical component never reached native useUtils/useContext');
  assert.strictEqual(getUntypedClient(compiledTrpcClient), getUntypedClient(trpcClient), 'Actual canonical component did not call the same real tRPC provider');

  return {
    kind,
    pass: true,
    factorySha256: sha(build.code),
    realReactVersion: React.version,
    realQueryClient: true,
    sameProviderStrictIdentity: true,
    canonicalComponentReachedRealProvider: true,
    actualCanonicalComponentRendered: sourceRendered,
    networkRequests: requests,
    authenticatedSessionCreated: false,
    productionWrites: false,
  };
}
