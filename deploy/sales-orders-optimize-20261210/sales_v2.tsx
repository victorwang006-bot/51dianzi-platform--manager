/* global p, a, c, J, sr, or, ir, cr, cn, nt, be, cs, ea, tn, Ww */
// Auto-generated from canonical businessSalesOrderMoney.ts + BusinessSalesOrdersPage.tsx + BusinessSalesOrdersPage.css
function __sv2_h(type: any, props: any, ...children: any[]) {
  const { key, ...rest } = props || {};
  return (children.length > 1 ? c : a)(
    type,
    {
      ...rest,
      ...(children.length
        ? { children: children.length === 1 ? children[0] : children }
        : {}),
    },
    key,
  );
}
const __sv2_Fragment = p.Fragment;
const __sv2_React = p,
  __sv2_trpc = nt,
  __sv2_useAuth = ea,
  __sv2_useScope = be,
  __sv2_ButtonComp = J,
  __sv2_Dialog = sr,
  __sv2_Content = or,
  __sv2_Header = ir,
  __sv2_Title = cr,
  __sv2_Customer = cn,
  __sv2_CustomerCreateForm = Ww,
  __sv2_StockDelivery = tn;

const __sv2_SCALE = 1000000n;
const __sv2_PRICE = /^(?:0|[1-9]\d{0,14})(?:\.\d{1,4})?$/;
function __sv2_micro(value: unknown): bigint {
  const s = String(value ?? "0").trim();
  if (!/^-?\d+(?:\.\d{1,6})?$/.test(s)) throw Error("金额格式无效");
  const neg = s[0] === "-",
    [w, f = ""] = (neg ? s.slice(1) : s).split(".");
  return (
    (BigInt(w) * __sv2_SCALE + BigInt(f.padEnd(6, "0"))) * (neg ? -1n : 1n)
  );
}
function __sv2_div(n: bigint, d: bigint): bigint {
  const sign = n < 0n ? -1n : 1n,
    v = n < 0n ? -n : n;
  return sign * ((v * 2n + d) / (d * 2n));
}
function __sv2_text(n: bigint): string {
  const neg = n < 0n,
    v = neg ? -n : n;
  return (
    (neg ? "-" : "") +
    v / __sv2_SCALE +
    "." +
    String(v % __sv2_SCALE).padStart(6, "0")
  );
}
function __sv2_money(value: unknown, digits: number = 2) {
  if (value === null || value === undefined || value === "") return "—";
  try {
    const n = typeof value === "bigint" ? value : __sv2_micro(value),
      factor = 10n ** BigInt(6 - digits),
      v = __sv2_div(n, factor),
      abs = v < 0n ? -v : v,
      base = 10n ** BigInt(digits);
    return (
      "¥" +
      (v < 0n ? "-" : "") +
      String(abs / base).replace(/\B(?=(\d{3})+(?!\d))/g, ",") +
      (digits ? "." + String(abs % base).padStart(digits, "0") : "")
    );
  } catch {
    return "—";
  }
}
function __sv2_trim(v: any) {
  return String(v ?? "")
    .replace(/(\.\d*?)0+$/, "$1")
    .replace(/\.$/, "");
}
function __sv2_id() {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return (
    "sv2_" +
    Array.from(bytes, (b: any) => b.toString(16).padStart(2, "0")).join("")
  );
}
function __sv2_date(v: any) {
  return v ? String(v).slice(0, 10) : "";
}
function __sv2_today() {
  const d = new Date();
  return (
    d.getFullYear() +
    "-" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getDate()).padStart(2, "0")
  );
}
function __sv2_paid(o: any) {
  return (
    __sv2_micro(o?.paidAmount ?? "0") + __sv2_micro(o?.monthlyAmount ?? "0")
  );
}
function __sv2_due(o: any) {
  const n = __sv2_micro(o.totalAmount) - __sv2_paid(o);
  return n > 0n ? n : 0n;
}
function __sv2_complete(o: any) {
  return (
    ["completed", "complete"].includes(o.status) ||
    (o.status !== "cancelled" &&
      o.orderedQty > 0 &&
      o.shippedQty >= o.orderedQty &&
      __sv2_paid(o) >= __sv2_micro(o.totalAmount))
  );
}
function __sv2_status(o: any) {
  return o.status === "cancelled"
    ? "已取消"
    : __sv2_complete(o)
      ? "已完成"
      : "待交付";
}
function __sv2_known(o: any) {
  return (
    o?.profitBreakdown?.costAmount != null &&
    o?.profitBreakdown?.netProfit != null
  );
}
function __sv2_error(err: any) {
  const code = err?.data?.code ?? err?.shape?.data?.code ?? "",
    raw = String(err?.message ?? "");
  if (["FORBIDDEN", "UNAUTHORIZED"].includes(code) || /403|401/.test(raw))
    return "登录或操作权限已变化，请重新登录并刷新订单。";
  if (code === "NOT_FOUND") return "订单、客户或批次已不可访问，请刷新后重试。";
  if (code === "CONFLICT")
    return /[\u4e00-\u9fff]/.test(raw) && !/^\s*[\[{]/.test(raw)
      ? raw
      : "订单版本或库存已变化，请重新读取后核对。";
  if (code === "BAD_REQUEST" || /^\s*[\[{]/.test(raw) || /Zod|JSON/.test(raw))
    return "提交内容不符合服务器校验，请检查数量、单价、费用名称、确认说明和日期。";
  return "网络异常或服务暂不可用，结果尚未确认。请重试原请求，不要重复创建订单。";
}
function __sv2_receiptKey(scope: any) {
  return "sv2-created-receipt:" + scope;
}
function __sv2_receipt(scope: string, value?: any) {
  try {
    if (value === undefined)
      return JSON.parse(
        sessionStorage.getItem(__sv2_receiptKey(scope)) || "null",
      );
    if (value === null) sessionStorage.removeItem(__sv2_receiptKey(scope));
    else sessionStorage.setItem(__sv2_receiptKey(scope), JSON.stringify(value));
  } catch {}
  return null;
}
function __sv2_createDraft(scope: string, value?: any) {
  try {
    const key = "sv2-create-request:" + scope;
    if (value === undefined)
      return JSON.parse(sessionStorage.getItem(key) || "null");
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {}
  return null;
}
function __sv2_definite(err: any) {
  return [
    "BAD_REQUEST",
    "FORBIDDEN",
    "UNAUTHORIZED",
    "NOT_FOUND",
    "CONFLICT",
  ].includes(err?.data?.code ?? "");
}
function __sv2_form(o: any) {
  return {
    customerId: o.customerId,
    customerName: o.customerName,
    source: o.sourceType,
    owner: o.createdByName,
    orderDate: __sv2_date(o.createdAt),
    dueDate: __sv2_date(o.dueDate),
    salesTaxMode: o.salesTaxMode ?? "",
    confirmationNote: o.confirmationNote ?? "",
    customerConfirmed: true,
    lines: (o.items ?? []).map((i: any) => ({
      ...i,
      orderItemId: i.id,
      qty: String(i.orderedQty),
      price: __sv2_trim(i.unitPrice),
      allocations: (o.companyStockAllocations ?? [])
        .filter((x: any) => x.orderItemId === i.id)
        .map((x: any) => ({ ...x, qty: String(x.qty - x.releasedQty) })),
    })),
    expenses: o.expenseItems?.length
      ? o.expenseItems.map((e: any) => ({
          title: e.title,
          amount: __sv2_trim(e.amount),
          note: e.note ?? "",
        }))
      : __sv2_micro(o.salesExpenses ?? "0") > 0n
        ? [
            {
              title: "历史销售费用",
              amount: __sv2_trim(o.salesExpenses),
              note: "",
            },
          ]
        : [],
    shipmentDates: Object.fromEntries(
      (o.shipments ?? []).map((s: any) => [s.id, __sv2_date(s.createdAt)]),
    ),
    demand: null,
  };
}
function __sv2_new(owner: any) {
  return {
    customerId: null,
    customerName: "",
    source: "company_stock",
    owner: owner ?? "当前登录用户",
    orderDate: __sv2_today(),
    dueDate: "",
    salesTaxMode: "tax_included",
    confirmationNote: "",
    customerConfirmed: false,
    lines: [],
    expenses: [],
    shipmentDates: {},
    demand: null,
  };
}
function __sv2_totals(f: any) {
  let sales = 0n,
    expense = 0n,
    qty = 0;
  for (const l of f.lines) {
    if (!/^\d+$/.test(String(l.qty)) || !__sv2_PRICE.test(String(l.price)))
      return { sales: null, expense: null, qty };
    sales += __sv2_micro(l.price) * BigInt(l.qty);
    qty += Number(l.qty);
  }
  for (const e of f.expenses) {
    if (!__sv2_PRICE.test(String(e.amount)))
      return { sales, expense: null, qty };
    expense += __sv2_micro(e.amount);
  }
  return { sales, expense, qty };
}
function __sv2_localFinance(base: any, f: any) {
  const t = __sv2_totals(f);
  if (t.sales === null || t.expense === null || !__sv2_known(base)) return null;
  const cost = __sv2_micro(base.profitBreakdown.costAmount),
    margin = t.sales - cost,
    tax =
      f.salesTaxMode === "tax_included" ? __sv2_div(margin * 13n, 100n) : 0n,
    grossNumerator = margin * (f.salesTaxMode === "tax_included" ? 87n : 100n),
    gross = __sv2_div(grossNumerator, 100n),
    commissionBaseNumerator = grossNumerator - t.expense * 100n,
    commissionBase = __sv2_div(commissionBaseNumerator, 100n),
    rate =
      commissionBaseNumerator <= 50000n * __sv2_SCALE * 100n
        ? 15
        : commissionBaseNumerator <= 100000n * __sv2_SCALE * 100n
          ? 18
          : 20,
    com =
      __sv2_div(
        (commissionBaseNumerator > 0n ? commissionBaseNumerator : 0n) * BigInt(rate),
        100n * 100n * 10000n,
      ) * 10000n,
    net = gross - t.expense - com;
  return {
    sales: t.sales,
    cost,
    margin,
    tax,
    gross,
    commissionBase,
    expense: t.expense,
    net,
    rate,
    com,
    goods: base.profitBreakdown.goodsAmount,
    procFee: base.profitBreakdown.procurementExpenseAmount,
  };
}
function __sv2_orderProfit(o: any) {
  if (!__sv2_known(o)) return null;
  const expense = __sv2_micro(o.salesExpenses ?? "0"),
    commissionBase = __sv2_micro(o.profitBreakdown.netProfit),
    gross = commissionBase + expense,
    com =
      o.commissionPreview?.estimatedAmount != null
        ? __sv2_micro(o.commissionPreview.estimatedAmount)
        : (() => {
            const rate =
              commissionBase <= 50000n * __sv2_SCALE
                ? 15n
                : commissionBase <= 100000n * __sv2_SCALE
                  ? 18n
                  : 20n;
            const pos = commissionBase > 0n ? commissionBase : 0n;
            return __sv2_div(pos * rate, 100n * 10000n) * 10000n;
          })(),
    rate =
      o.commissionPreview?.rate ??
      (commissionBase <= 50000n * __sv2_SCALE
        ? 15
        : commissionBase <= 100000n * __sv2_SCALE
          ? 18
          : 20),
    net = gross - expense - com;
  return { gross, expense, commissionBase, com, rate, net };
}
function __sv2_payload(f: any, requestId: any) {
  const common = {
    requestId,
    dueDate: f.dueDate || null,
    confirmationNote: f.confirmationNote.trim(),
    customerConfirmed: true,
  };
  if (f.source === "demand")
    return {
      ...common,
      demandId: f.demand?.id,
      ...(f.demand?.demandRevision
        ? { demandRevision: f.demand.demandRevision }
        : {}),
      items: f.lines.map((l: any) => ({
        demandItemId: l.sourceDemandItemId,
        qty: Number(l.qty),
        agreedUnitPrice: l.price.trim(),
      })),
    };
  return {
    ...common,
    customerId: f.customerId,
    salesTaxMode: f.salesTaxMode,
    items: f.lines.map((l: any) => ({
      partNumber: l.partNumber,
      brand: l.brand ?? "",
      pkg: l.pkg ?? "",
      dc: l.dc ?? "",
      qtyUnit: l.qtyUnit ?? "个",
      qty: Number(l.qty),
      agreedUnitPrice: l.price.trim(),
      allocations: l.allocations.map((x: any) => ({
        lotId: x.lotId,
        qty: Number(x.qty),
      })),
      deliveryRequirement: l.deliveryRequirement ?? "",
      note: l.note ?? "",
    })),
  };
}
function __sv2_editPreview(o: any, f: any) {
  if (
    !o ||
    !(o.sourceType === "company_stock" || o.companyStockAllocated) ||
    !f.salesTaxMode
  )
    return null;
  const lines = f.lines.map((l: any) => {
    const original = (o.companyStockAllocations ?? []).filter(
        (x: any) => x.orderItemId === l.orderItemId,
      ),
      delta = Number(l.qty) - Number(l.orderedQty);
    let allocations = original.map((x: any) => ({
      lotId: x.lotId,
      qty: x.qty - x.releasedQty,
    }));
    if (delta > 0 && allocations.length)
      allocations[allocations.length - 1].qty += delta;
    if (delta < 0) {
      let left = -delta;
      for (let k = allocations.length - 1; k >= 0; k--) {
        const take = Math.min(
          left,
          allocations[k].qty - (original[k].consumedQty ?? 0),
        );
        allocations[k].qty -= take;
        left -= take;
      }
    }
    return {
      ...l,
      allocations: allocations
        .filter((x: any) => x.qty > 0)
        .map((x: any) => ({ ...x, qty: String(x.qty) })),
    };
  });
  return __sv2_payload(
    {
      ...f,
      source: "company_stock",
      lines,
      confirmationNote: f.confirmationNote || "预估",
    },
    "sv2_preview_00000000",
  );
}
function __sv2_validate(f: any, o: any) {
  const errors = [];
  if (!f.customerId) errors.push("请选择客户");
  if (!f.lines.length || f.lines.length > (o ? 200 : 100))
    errors.push("请选择1至" + (o ? 200 : 100) + "行物料");
  if (!o && !f.confirmationNote.trim())
    errors.push("请填写客户确认说明");
  else if (f.confirmationNote.length > 500)
    errors.push("客户确认说明最多500字");
  if (!o && !f.customerConfirmed)
    errors.push("请勾选客户已确认数量、销售价格与交期");
  if (!o && f.source === "demand" && !f.demand) errors.push("请选择关联需求");
  let total = 0n;
  const requested = new Map();
  for (const [idx, l] of f.lines.entries()) {
    const q = Number(l.qty),
      name = l.partNumber || "第" + (idx + 1) + "行";
    if (
      !/^[1-9]\d*$/.test(String(l.qty)) ||
      !Number.isSafeInteger(q) ||
      q > 999999999
    )
      errors.push(name + "：数量须为1至999999999的整数");
    if (!__sv2_PRICE.test(String(l.price)))
      errors.push(name + "：单价须为非负金额，最多4位小数");
    else if (Number.isSafeInteger(q) && q > 0)
      total += __sv2_micro(l.price) * BigInt(q);
    if (!o && f.source === "company_stock") {
      if (!l.allocations?.length) errors.push(name + "：请选择公司库存批次");
      let sum = 0;
      for (const x of l.allocations ?? []) {
        const n = Number(x.qty);
        if (!/^[1-9]\d*$/.test(String(x.qty)))
          errors.push(name + "：批次分配须为正整数");
        sum += n;
        const used = (requested.get(x.lotId) ?? 0) + n;
        requested.set(x.lotId, used);
        if (x.availableQty != null && used > x.availableQty)
          errors.push(name + "：超过批次可售 " + x.availableQty);
      }
      if (sum !== q) errors.push(name + "：批次分配合计须等于销售数量");
    }
  }
  if (total > 999999999999999900n) errors.push("订单金额超出允许范围");
  if (f.expenses.length > 30) errors.push("销售费用最多30行");
  for (const [k, e] of f.expenses.entries()) {
    if (!e.title.trim() || e.title.length > 64)
      errors.push("费用第" + (k + 1) + "行：请填写项目，最多64字");
    if (!__sv2_PRICE.test(e.amount))
      errors.push("费用第" + (k + 1) + "行：金额须为非负数，最多4位小数");
    if (e.note.length > 500) errors.push("费用备注最多500字");
  }
  return errors;
}
function __sv2_diffs(o: any, f: any) {
  if (!o) return [];
  const old = __sv2_form(o),
    d: string[][] = [],
    push = (name: any, x: any, y: any) => {
      if (String(x) !== String(y))
        d.push([name, String(x || "—"), String(y || "—")]);
    };
  if (f.customerId !== o.customerId)
    push("客户", o.customerName, f.customerName);
  push("下单日期", old.orderDate, f.orderDate);
  push("约定交付", old.dueDate, f.dueDate);
  push(
    "销售口径",
    old.salesTaxMode === "tax_included"
      ? "含税"
      : old.salesTaxMode === "tax_excluded"
        ? "未税"
        : "待核",
    f.salesTaxMode === "tax_included"
      ? "含税"
      : f.salesTaxMode === "tax_excluded"
        ? "未税"
        : "待核",
  );
  f.lines.forEach((l: any, k: any) => {
    const prefix = f.lines.length > 1 ? l.partNumber + " " : "";
    push(prefix + "数量", old.lines[k]?.qty + " 件", l.qty + " 件");
    if (__sv2_trim(old.lines[k]?.price) !== __sv2_trim(l.price))
      push(
        prefix + "单价",
        __sv2_money(old.lines[k]?.price, 4),
        __sv2_money(l.price, 4),
      );
  });
  (o.shipments ?? []).forEach((s: any, idx: number) => {
    const nextDate = f.shipmentDates?.[s.id] ?? __sv2_date(s.createdAt);
    const label = (o.shipments ?? []).length > 1 ? "出货时间 #" + (idx + 1) : "出货时间";
    push(label, __sv2_date(s.createdAt), nextDate);
  });
  if (JSON.stringify(old.expenses) !== JSON.stringify(f.expenses))
    push(
      "销售费用",
      old.expenses
        .map(
          (e: any) =>
            e.title +
            " " +
            __sv2_money(e.amount) +
            (e.note ? "（" + e.note + "）" : ""),
        )
        .join("；") || "无",
      f.expenses
        .map(
          (e: any) =>
            e.title +
            " " +
            __sv2_money(e.amount) +
            (e.note ? "（" + e.note + "）" : ""),
        )
        .join("；") || "无",
    );
  push("客户确认说明", old.confirmationNote, f.confirmationNote);
  return d;
}


function __sv2_Input({ label, value, onChange, ...rest }: any) {
  return (
    <input
      className="crm-input"
      aria-label={label}
      value={value ?? ""}
      onChange={(e: any) => onChange(e.target.value)}
      {...rest}
    />
  );
}
function __sv2_Button({
  children,
  primary = false,
  danger = false,
  ...props
}: any) {
  return (
    <__sv2_ButtonComp
      type="button"
      variant="outline"
      className={
        "__sv2_btn " +
        (primary ? "__sv2_primary " : "") +
        (danger ? "__sv2_danger" : "")
      }
      {...props}
    >
      {children}
    </__sv2_ButtonComp>
  );
}
function __sv2_Finance({ finance, totals, estimated }: any) {
  return (
    <section className="aui-data-panel __sv2_card">
      <div className="__sv2_heading">
        <strong>
          {finance ? "利润与提成" : "销售汇总"}
          {estimated && finance ? "（预估）" : ""}
        </strong>
      </div>
      <div className="__sv2_kv">
        <span>销售额</span>
        <b>{__sv2_money(totals.sales)}</b>
      </div>
      {finance ? (
        <>
          <div className="__sv2_kv">
            <span>采购成本</span>
            <b>{__sv2_money(finance.cost)}</b>
          </div>
          {finance.goods != null && finance.procFee != null ? (
            <small className="__sv2_sub">
              货款 {__sv2_money(finance.goods)} + 采购费用{" "}
              {__sv2_money(finance.procFee)}
            </small>
          ) : null}
          <div className="__sv2_kv">
            <span>差价</span>
            <b>{__sv2_money(finance.margin)}</b>
          </div>
          <div className="__sv2_kv">
            <span>税扣</span>
            <b>{__sv2_money(-finance.tax)}</b>
          </div>
          <div className="__sv2_gross">
            <span>毛利</span>
            <b className={finance.gross < 0n ? "__sv2_red" : ""}>
              {__sv2_money(finance.gross)}
            </b>
          </div>
        </>
      ) : null}
      <div className="__sv2_kv">
        <span>销售费用</span>
        <b>{totals.expense === null ? "—" : __sv2_money(-totals.expense)}</b>
      </div>
      {finance ? (
        <>
          <div className="__sv2_com">
            <span>销售提成 {finance.rate}%</span>
            <b>{__sv2_money(-finance.com)}</b>
          </div>
          <div className="__sv2_tiers">
            {[
              [15, "≤5万 15%"],
              [18, "5–10万 18%"],
              [20, ">10万 20%"],
            ].map(([r, t]: any) => (
              <div key={r} className={finance.rate === r ? "on" : ""}>
                {t}
              </div>
            ))}
          </div>
          <div className="__sv2_net">
            <span>净利润</span>
            <b className={finance.net < 0n ? "__sv2_red" : ""}>
              {__sv2_money(finance.net)}
            </b>
          </div>
        </>
      ) : null}
    </section>
  );
}
function __sv2_Expenses({ rows, onChange, disabled }: any) {
  return (
    <section className="crm-order-section">
      <div className="__sv2_heading">
        <strong>销售费用</strong>
      </div>
      <div className="__sv2_tw">
        <table className="__sv2_table __sv2_exp">
          <thead>
            <tr>
              <th>项目</th>
              <th>金额</th>
              <th>备注</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((e: any, k: any) => (
                <tr key={k}>
                  <td>
                    <__sv2_Input
                      label={"费用第" + (k + 1) + "行项目"}
                      list="__sv2_exp_names"
                      maxLength={64}
                      value={e.title}
                      disabled={disabled}
                      onChange={(v: any) =>
                        onChange(
                          rows.map((x: any, j: any) =>
                            j === k ? { ...x, title: v } : x,
                          ),
                        )
                      }
                      placeholder="选择或输入"
                    />
                  </td>
                  <td>
                    <__sv2_Input
                      label={"费用第" + (k + 1) + "行金额"}
                      inputMode="decimal"
                      value={e.amount}
                      disabled={disabled}
                      onChange={(v: any) =>
                        onChange(
                          rows.map((x: any, j: any) =>
                            j === k ? { ...x, amount: v } : x,
                          ),
                        )
                      }
                      placeholder="0.00"
                    />
                  </td>
                  <td>
                    <__sv2_Input
                      label={"费用第" + (k + 1) + "行备注"}
                      maxLength={500}
                      value={e.note}
                      disabled={disabled}
                      onChange={(v: any) =>
                        onChange(
                          rows.map((x: any, j: any) =>
                            j === k ? { ...x, note: v } : x,
                          ),
                        )
                      }
                      placeholder="付款对象、发票"
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="__sv2_link"
                      disabled={disabled}
                      onClick={() =>
                        onChange(rows.filter((_: any, j: any) => j !== k))
                      }
                    >
                      删除
                    </button>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={4} className="__sv2_muted">
                  暂无销售费用
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <datalist id="__sv2_exp_names">
        {["开票税点", "运费", "客户返点", "中介佣金", "招待费", "其他"].map(
          (t: any) => (
            <option key={t} value={t} />
          ),
        )}
      </datalist>
      {!disabled ? (
        <__sv2_Button
          disabled={rows.length >= 30}
          onClick={() =>
            onChange([...rows, { title: "", amount: "", note: "" }])
          }
        >
          ＋ 添加费用
        </__sv2_Button>
      ) : null}
    </section>
  );
}
function __sv2_parseAuditNote(note: any) {
  const text = String(note ?? "").trim();
  if (!text) return { items: [] as string[], reason: "" };
  const parts = text
    .split(/\n|；/)
    .map((s) => s.trim())
    .filter(Boolean);
  const items: string[] = [];
  let reason = "";
  parts.forEach((p) => {
    if (/^原因[：:]/.test(p)) reason = p.replace(/^原因[：:]\s*/, "");
    else items.push(p);
  });
  return { items, reason };
}
const __sv2_cache = new Map();
function __sv2_Page({ ready, state, embedded }: any) {
  const identity = __sv2_useScope(),
    auth = __sv2_useAuth(),
    utils = __sv2_trpc.useUtils(),
    [keyword, setKeyword] = __sv2_React.useState<any>(""),
    [search, setSearch] = __sv2_React.useState<any>(""),
    [tab, setTab] = __sv2_React.useState<any>("all"),
    [page, setPage] = __sv2_React.useState<any>(1),
    [session, setSession] = __sv2_React.useState<any>(null),
    [details, setDetails] = __sv2_React.useState<any>({}),
    [notice, setNotice] = __sv2_React.useState<any>("");
  const enabled = ready && identity.ready,
    list = __sv2_trpc.crmSalesOrder.list.useQuery(
      {
        keyword: search,
        page,
        pageSize: 20,
        ...(embedded ? { customerId: embedded.customer.id } : {}),
      },
      { enabled, retry: false, staleTime: 15000, placeholderData: undefined },
    ),
    rows = enabled && !list.isError ? (list.data?.items ?? []) : [],
    epoch = rows.map((x: any) => x.id + ":" + x.version).join(","),
    root = __sv2_React.useRef<any>(null),
    scope = identity.identityKey;
  const rowsRef = __sv2_React.useRef<any>(rows);
  rowsRef.current = rows;
  __sv2_React.useEffect(() => {
    setDetails({});
    setSession(null);
  }, [scope]);
  __sv2_React.useEffect(() => {
    if (ready && identity.ready) {
      const receipt = __sv2_receipt(identity.storageScope),
        recovery = __sv2_createDraft(identity.storageScope);
      if (receipt) {
        setNotice(
          receipt.expenses?.length
            ? "订单已创建，但销售费用未保存，请打开订单补录。"
            : "订单已创建，请核对创建结果。",
        );
        setSession({
          id: receipt.id,
          key: scope + ":" + receipt.id,
          initialExpenses: receipt.expenses,
        });
      } else if (recovery) {
        setNotice("新建保存结果待确认，请重试原请求核验，不能重复创建。");
        setSession({ new: true, key: recovery.payload.requestId, recovery });
      }
    }
  }, [ready, identity.ready, identity.storageScope, scope]);
  __sv2_React.useEffect(() => {
    if (!enabled || !rows.length) return;
    let alive = true,
      active = 0;
    const queue: any[] = [],
      queued = new Set(),
      observer = new IntersectionObserver(
        (entries: any) => {
          entries.forEach((e: any) => {
            if (e.isIntersecting) enqueue(Number(e.target.dataset.orderId));
          });
        },
        { rootMargin: "0px" },
      );
    const pump = () => {
      while (alive && active < 3 && queue.length) {
        const row = queue.shift(),
          key = scope + ":" + row.id + ":" + row.version,
          cached = __sv2_cache.get(key);
        if (cached && Date.now() - cached.at < 60000) {
          setDetails((v: any) => ({ ...v, [row.id]: cached.data }));
          continue;
        }
        active++;
        utils.crmSalesOrder.get
          .fetch(
            { id: row.id, ...(embedded ? { customerId: row.customerId } : {}) },
            { staleTime: 0 },
          )
          .then((data: any) => {
            if (
              !alive ||
              data.id !== row.id ||
              data.customerId !== row.customerId
            )
              return;
            __sv2_cache.set(key, { at: Date.now(), data });
            if (__sv2_cache.size > 100)
              __sv2_cache.delete(__sv2_cache.keys().next().value);
            setDetails((v: any) => ({ ...v, [row.id]: data }));
          })
          .catch(() => {})
          .finally(() => {
            active--;
            pump();
          });
      }
    };
    function enqueue(id: any) {
      if (queued.has(id)) return;
      const row = rowsRef.current.find((x: any) => x.id === id);
      if (!row) return;
      queued.add(id);
      queue.push(row);
      pump();
    }
    root.current
      ?.querySelectorAll("[data-order-id]")
      .forEach((el: any) => observer.observe(el));
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [scope, enabled, epoch, tab]);
  const completed = (o: any) => __sv2_complete(o),
    filtered = rows.filter(
      (o: any) =>
        tab === "all" ||
        (tab === "cancelled" && o.status === "cancelled") ||
        (tab === "completed" && completed(o)) ||
        (tab === "payment" &&
          o.status !== "cancelled" &&
          !completed(o) &&
          __sv2_due(o) > 0n) ||
        (tab === "shipment" &&
          o.status !== "cancelled" &&
          !completed(o) &&
          o.shippedQty < o.orderedQty),
    ),
    profitRows = filtered.filter((o: any) => __sv2_known(details[o.id] ?? o)),
    showProfit = rows.some((o: any) => __sv2_known(details[o.id] ?? o));
  let sales = 0n,
    due = 0n,
    gross = 0n,
    net = 0n;
  filtered.forEach((o: any) => {
    sales += __sv2_micro(o.totalAmount);
    if (o.status !== "cancelled") due += __sv2_due(o);
    const p = o.status !== "cancelled" ? __sv2_orderProfit(details[o.id] ?? o) : null;
    if (p) {
      gross += p.gross;
      net += p.net;
    }
  });
  const refresh = () => {
    __sv2_cache.clear();
    setDetails({});
    list.refetch();
  };
  return (
    <div className="__sv2_scope" ref={root}>
      <style>{__sv2_css}</style>
      <div className="aui-data-panel __sv2_toolbar">
        <__sv2_Input
          label="订单搜索"
          value={keyword}
          maxLength={128}
          onChange={setKeyword}
          placeholder="订单号、需求号、项目、客户、型号"
          onKeyDown={(e: any) => {
            if (e.key === "Enter") {
              setSearch(keyword.trim());
              setPage(1);
            }
          }}
        />
        <__sv2_Button
          onClick={() => {
            setSearch(keyword.trim());
            setPage(1);
          }}
        >
          筛选
        </__sv2_Button>
        <__sv2_Button onClick={refresh}>刷新</__sv2_Button>
        <__sv2_Button
          primary
          disabled={!enabled}
          onClick={() => setSession({ new: true, key: __sv2_id() })}
        >
          新建业务订单
        </__sv2_Button>
      </div>
      <div className="__sv2_summary">
        <div>
          <span>订单金额</span>
          <b>{__sv2_money(sales)}</b>
        </div>
        <div>
          <span>待收款</span>
          <b>{__sv2_money(due)}</b>
        </div>
        {showProfit ? (
          <>
            <div>
              <span>毛利</span>
              <b>{__sv2_money(gross)}</b>
            </div>
            <div>
              <span>净利润</span>
              <b className={net < 0n ? "__sv2_red" : "__sv2_green"}>
                {__sv2_money(net)}
              </b>
              <small>
                已核算 {profitRows.length}/{filtered.length} 行
              </small>
            </div>
          </>
        ) : null}
      </div>
      <div className="__sv2_tabs" role="tablist">
        {[
          ["all", "全部"],
          ["payment", "待收款"],
          ["shipment", "待出货"],
          ["completed", "已完成"],
          ["cancelled", "已取消"],
        ].map(([id, title]: any) => (
          <button
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "on" : ""}
            key={id}
            onClick={() => setTab(id)}
          >
            {title}
          </button>
        ))}
      </div>
      {list.isError ? (
        <div role="alert" className="__sv2_alert">
          {__sv2_error(list.error)}
        </div>
      ) : null}
      {list.isFetching ? (
        <p role="status" className="__sv2_muted">
          正在读取订单…
        </p>
      ) : null}
      <div className="__sv2_listwrap">
        <table className="crm-sales-orders-table admin-table-readable __sv2_list">
          <thead>
            <tr>
              {[
                "订单号 / 日期",
                "客户",
                "料号 / 品牌",
                "数量 / 单价",
                "订单金额",
                ...(showProfit ? ["毛利 / 提成", "净利润"] : []),
                "收款",
                "出货",
                "负责人",
                "操作",
              ].map((t: any) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((o: any) => {
              const d = details[o.id] ?? o,
                i = d.items?.[0],
                open = (action: any) =>
                  setSession({ id: o.id, key: scope + ":" + o.id, action }),
                cancel = o.status === "cancelled",
                ro = cancel || completed(o),
                profit = !cancel ? __sv2_orderProfit(d) : null;
              return (
                <tr data-order-id={o.id} key={o.id}>
                  <td>
                    <button
                      type="button"
                      className="crm-sales-orders-order-link __sv2_order"
                      onClick={() => open("edit")}
                    >
                      {o.orderNumber}
                    </button>
                    <small>
                      {__sv2_date(o.createdAt).replace(/-/g, "/")} ·{" "}
                      {__sv2_status(o)}
                    </small>
                  </td>
                  <td>
                    <div className="admin-cell-primary">{o.customerName}</div>
                    <small>
                      {o.sourceType === "company_stock"
                        ? "公司库存"
                        : o.demandNo || "需求采购"}
                    </small>
                  </td>
                  <td>
                    <div className="admin-cell-primary">
                      {i?.partNumber ?? "正在读取…"}
                      {d.items?.length > 1
                        ? " +" + (d.items.length - 1) + "项"
                        : ""}
                    </div>
                    <small>
                      {i
                        ? [i.brand, i.dc ? "DC " + i.dc : ""]
                            .filter(Boolean)
                            .join(" · ")
                        : "—"}
                    </small>
                  </td>
                  <td className="__sv2_n">
                    {o.orderedQty} 件
                    <small>
                      {d.items?.length === 1
                        ? __sv2_money(i.price ?? i.unitPrice, 4) + "/件"
                        : d.items?.length > 1
                          ? "多价"
                          : "—"}
                    </small>
                  </td>
                  <td className="__sv2_n">
                    {__sv2_money(o.totalAmount)}
                    <small>
                      {o.currencyLabel ??
                        (o.salesTaxMode === "tax_included"
                          ? "人民币（含税）"
                          : o.salesTaxMode === "tax_excluded"
                            ? "人民币（未税）"
                            : "税口径待核")}
                    </small>
                    {__sv2_micro(o.salesExpenses ?? "0") > 0n ? (
                      <small>费用 {__sv2_money(o.salesExpenses)}</small>
                    ) : null}
                  </td>
                  {showProfit ? (
                    <>
                      <td className="__sv2_n">
                        {cancel ? (
                          "—"
                        ) : profit ? (
                          <>
                            <b
                              className={
                                profit.gross < 0n ? "__sv2_red" : ""
                              }
                            >
                              {__sv2_money(profit.gross)}
                            </b>
                            <small>
                              提成 {profit.rate}% · {__sv2_money(profit.com)}
                            </small>
                          </>
                        ) : (
                          <small>—</small>
                        )}
                      </td>
                      <td className="__sv2_n">
                        {cancel ? (
                          "—"
                        ) : profit ? (
                          <b
                            className={
                              profit.net < 0n ? "__sv2_red" : "__sv2_green"
                            }
                          >
                            {__sv2_money(profit.net)}
                          </b>
                        ) : (
                          <small>—</small>
                        )}
                      </td>
                    </>
                  ) : null}
                  <td>
                    <div>
                      <span
                        className={
                          __sv2_due(o) === 0n
                            ? "__sv2_green"
                            : __sv2_paid(o) > 0n
                              ? "__sv2_amber"
                              : "__sv2_muted"
                        }
                      >
                        ●
                      </span>{" "}
                      {o.paymentStatus === "monthly"
                        ? "月结登记"
                        : __sv2_due(o) === 0n
                          ? "已收款"
                          : __sv2_paid(o) > 0n
                            ? "部分收款"
                            : "未收款"}
                    </div>
                    {!cancel ? (
                      <small>待收 {__sv2_money(__sv2_due(o))}</small>
                    ) : null}
                  </td>
                  <td>
                    <div>
                      <span
                        className={
                          o.shippedQty >= o.orderedQty
                            ? "__sv2_green"
                            : o.shippedQty > 0
                              ? "__sv2_amber"
                              : "__sv2_muted"
                        }
                      >
                        ●
                      </span>{" "}
                      {o.shipmentStatus === "shipped"
                        ? "已出货"
                        : o.shippedQty > 0
                          ? "部分出货"
                          : "未出货"}
                    </div>
                    <small>
                      {o.shippedQty}/{o.orderedQty}
                    </small>
                  </td>
                  <td>
                    <small>{o.createdByName}</small>
                  </td>
                  <td className="__sv2_actions">
                    <button type="button" onClick={() => open("edit")}>
                      {cancel ? "查看" : completed(o) ? "编辑" : "查看"}
                    </button>
                    {!ro ? (
                      <>
                        <button type="button" onClick={() => open("payment")}>
                          收款
                        </button>
                        <button type="button" onClick={() => open("shipment")}>
                          出货
                        </button>
                      </>
                    ) : null}
                  </td>
                </tr>
              );
            })}
            {!filtered.length && !list.isFetching ? (
              <tr>
                <td colSpan={showProfit ? 11 : 9} className="__sv2_empty">
                  当前页暂无符合此页签的订单
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="aui-pagination __sv2_pagination">
        <span>
          共 {list.data?.total ?? 0} 条 · 当前页 {filtered.length} 条
        </span>
        <div>
          <__sv2_Button
            disabled={page <= 1 || list.isFetching}
            onClick={() => setPage(page - 1)}
          >
            上一页
          </__sv2_Button>
          <span>
            第 {page} / {Math.max(1, Math.ceil((list.data?.total ?? 0) / 20))}{" "}
            页
          </span>
          <__sv2_Button
            disabled={page * 20 >= (list.data?.total ?? 0) || list.isFetching}
            onClick={() => setPage(page + 1)}
          >
            下一页
          </__sv2_Button>
        </div>
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      {session ? (
        <__sv2_Editor
          key={scope + session.key}
          session={session}
          enabled={enabled}
          embedded={embedded}
          onClose={() => setSession(null)}
          onChanged={(msg: any) => {
            setNotice(msg);
            refresh();
            embedded?.onOrderChanged?.();
          }}
        />
      ) : null}
    </div>
  );
}
function __sv2_Editor({ session, enabled, embedded, onClose, onChanged }: any) {
  const identity = __sv2_useScope(),
    auth = __sv2_useAuth(),
    utils = __sv2_trpc.useUtils(),
    [orderId, setOrderId] = __sv2_React.useState<any>(session.id ?? null),
    [order, setOrder] = __sv2_React.useState<any>(null),
    [form, setForm] = __sv2_React.useState<any>(
      () =>
        session.recovery?.frozen ??
        __sv2_new(auth.user?.name ?? auth.user?.username),
    ),
    [error, setError] = __sv2_React.useState<any>(""),
    [review, setReview] = __sv2_React.useState<any>(false),
    [reason, setReason] = __sv2_React.useState<any>(""),
    [history, setHistory] = __sv2_React.useState<any>(false),
    [picker, setPicker] = __sv2_React.useState<any>(null),
    [customerPicker, setCustomerPicker] = __sv2_React.useState<any>(false),
    [customerCreateOpen, setCustomerCreateOpen] = __sv2_React.useState<any>(false),
    [customerCreateSeed, setCustomerCreateSeed] = __sv2_React.useState<any>(""),
    [lotSearch, setLotSearch] = __sv2_React.useState<any>(""),
    [lotKeyword, setLotKeyword] = __sv2_React.useState<any>(""),
    [lotPage, setLotPage] = __sv2_React.useState<any>(1),
    [pending, setPending] = __sv2_React.useState<any>(session.recovery ?? null),
    [busy, setBusy] = __sv2_React.useState<any>(false),
    [payOpen, setPayOpen] = __sv2_React.useState<any>(session.action === "payment"),
    [shipOpen, setShipOpen] = __sv2_React.useState<any>(
      session.action === "shipment",
    ),
    [pay, setPay] = __sv2_React.useState<any>({
      method: "bank",
      amount: "",
      date: __sv2_today(),
      note: "",
    }),
    [ship, setShip] = __sv2_React.useState<any>({
      method: "pickup",
      company: "",
      number: "",
      qty: {},
    }),
    [cancelOpen, setCancelOpen] = __sv2_React.useState<any>(false),
    [cancelReason, setCancelReason] = __sv2_React.useState<any>(""),
    [previewInput, setPreviewInput] = __sv2_React.useState<any>(null),
    [demandSearch, setDemandSearch] = __sv2_React.useState<any>("");
  const [createId] = __sv2_React.useState<any>(
      () => session.recovery?.payload.requestId ?? __sv2_id(),
    ),
    [expenseId] = __sv2_React.useState<any>(__sv2_id),
    reviseId = __sv2_React.useRef<any>(__sv2_id()),
    guard = __sv2_React.useRef<any>({
      alive: true,
      enabled,
      identity: identity.identityKey,
    }),
    running = __sv2_React.useRef<any>(false),
    startIdentity = __sv2_React.useRef<any>(identity.identityKey);
  guard.current.enabled = enabled;
  guard.current.identity = identity.identityKey;
  __sv2_React.useEffect(
    () => () => {
      guard.current.alive = false;
    },
    [],
  );
  const writable = () =>
    guard.current.alive &&
    guard.current.enabled &&
    guard.current.identity === startIdentity.current;
  const isNew = !orderId,
    read = __sv2_trpc.crmSalesOrder.get.useQuery(
      {
        id: orderId ?? 1,
        ...(embedded ? { customerId: embedded.customer.id } : {}),
      },
      {
        enabled: enabled && !!orderId,
        retry: false,
        staleTime: 0,
        refetchOnMount: "always",
        placeholderData: undefined,
      },
    ),
    create = __sv2_trpc.crmSalesOrder.createCompanyStock.useMutation({
      retry: false,
    }),
    createDemand = __sv2_trpc.crmSalesOrder.create.useMutation({ retry: false }),
    revise = __sv2_trpc.crmSalesOrder.revise.useMutation({ retry: false }),
    payment = __sv2_trpc.crmSalesOrder.recordPayment.useMutation({ retry: false }),
    shipment = __sv2_trpc.crmSalesOrder.shipCompanyStock.useMutation({
      retry: false,
    }),
    cancel = __sv2_trpc.crmSalesOrder.cancel.useMutation({ retry: false }),
    allocate = __sv2_trpc.crmSalesOrder.allocateCompanyStock.useMutation({
      retry: false,
    });
  __sv2_React.useEffect(() => {
    if (
      enabled &&
      read.isSuccess &&
      !read.isFetching &&
      read.data?.id === orderId &&
      (!embedded || read.data.customerId === embedded.customer.id) &&
      !order
    ) {
      setOrder(read.data);
      setForm({
        ...__sv2_form(read.data),
        ...(session.initialExpenses
          ? { expenses: session.initialExpenses }
          : {}),
      });
      if (session.initialExpenses?.length)
        setError("订单已创建，但销售费用未保存，请补录。不会再次创建订单。");
      setPay((v: any) => ({
        ...v,
        amount: __sv2_trim(__sv2_text(__sv2_due(read.data))),
      }));
    }
  }, [read.data, read.isFetching, orderId, enabled, order]);
  const readonly = !isNew && order?.status === "cancelled",
    locked = busy || !!pending || !enabled || readonly,
    customerLocked = false,
    totals = __sv2_totals(form),
    diffs = order ? __sv2_diffs(order, form) : [],
    errors = __sv2_validate(form, order),
    change = (patch: any) => {
      if (!locked) {
        setForm((v: any) => ({ ...v, ...patch }));
        setError("");
        setReview(false);
      }
    },
    changeLine = (k: any, patch: any) =>
      change({
        lines: form.lines.map((l: any, j: any) =>
          j === k ? { ...l, ...patch } : l,
        ),
      });
  const lots = __sv2_trpc.crmSalesOrder.companyStockCandidates.useQuery(
    {
      customerId: form.customerId ?? 1,
      keyword: lotKeyword,
      page: lotPage,
      pageSize: 20,
      ...(!isNew && order?.companyStockAllocations?.length
        ? {
            selectedLotIds: Array.from(
              new Set(order.companyStockAllocations.map((x: any) => x.lotId)),
            ),
          }
        : {}),
    },
    {
      enabled:
        enabled &&
        !!form.customerId &&
        (form.source === "company_stock" || shipOpen) &&
        !readonly,
      retry: false,
      staleTime: 10000,
      placeholderData: undefined,
    },
  );
  const demands = __sv2_trpc.crmSalesOrder.candidates.useQuery(
    {
      customerId: form.customerId ?? 1,
      keyword: demandSearch,
      page: 1,
      pageSize: 10,
    },
    {
      enabled:
        enabled && isNew && form.source === "demand" && !!form.customerId,
      retry: false,
      staleTime: 0,
      placeholderData: undefined,
    },
  );
  const signature = JSON.stringify([
    form.lines.map((l: any) => [l.qty, l.price, l.allocations]),
    form.salesTaxMode,
    form.customerId,
    form.confirmationNote,
    form.dueDate,
  ]);
  __sv2_React.useEffect(() => {
    setPreviewInput(null);
    if (
      !enabled ||
      form.source !== "company_stock" ||
      !form.customerId ||
      !form.lines.length
    )
      return;
    const timer = setTimeout(() => {
      try {
        let payload = isNew
          ? __sv2_payload(
              { ...form, confirmationNote: form.confirmationNote || "预估" },
              createId,
            )
          : __sv2_editPreview(order, form);
        if (
          !payload ||
          form.lines.some(
            (l: any) => !/^[1-9]\d*$/.test(l.qty) || !__sv2_PRICE.test(l.price),
          )
        )
          return;
        setPreviewInput(payload);
      } catch {}
    }, 450);
    return () => clearTimeout(timer);
  }, [signature, isNew, order, enabled]);
  const preview = __sv2_trpc.crmSalesOrder.previewCompanyStock.useQuery(
    previewInput ?? {
      customerId: form.customerId ?? 1,
      items: [],
      salesTaxMode: "tax_included",
      dueDate: null,
      confirmationNote: "预估",
      customerConfirmed: true,
    },
    {
      enabled: enabled && !!previewInput && !readonly,
      retry: false,
      staleTime: 10000,
      placeholderData: undefined,
    },
  );
  const sameQty =
      order &&
      form.lines.every((l: any) => Number(l.qty) === l.orderedQty) &&
      form.salesTaxMode === order.salesTaxMode,
    financeBase =
      !isNew && sameQty
        ? order
        : previewInput &&
            preview.isSuccess &&
            !preview.isFetching &&
            !preview.isError
          ? preview.data
          : null,
    finance =
      readonly && order
        ? __sv2_localFinance(order, form)
        : __sv2_localFinance(financeBase, form),
    estimated = isNew || diffs.length > 0;
  const refresh = async () => {
    const data = await utils.crmSalesOrder.get.fetch(
      {
        id: orderId,
        ...(embedded ? { customerId: embedded.customer.id } : {}),
      },
      { staleTime: 0 },
    );
    if (writable()) {
      setOrder(data);
      setForm(__sv2_form(data));
      reviseId.current = __sv2_id();
      setReason("");
      setReview(false);
      setPending(null);
      setPay((v: any) => ({
        ...v,
        amount: __sv2_trim(__sv2_text(__sv2_due(data))),
      }));
    }
    return data;
  };
  const finish = async (result: any, frozen: any) => {
    if (!writable()) return;
    const id = result.id;
    __sv2_receipt(identity.storageScope, { id, expenses: frozen.expenses });
    __sv2_createDraft(identity.storageScope, null);
    setOrderId(id);
    const data = await utils.crmSalesOrder.get.fetch({ id }, { staleTime: 0 });
    if (!writable()) return;
    setOrder(data);
    setForm(__sv2_form(data));
    if (frozen.expenses.length) {
      try {
        await revise.mutateAsync({
          id,
          version: data.version,
          requestId: expenseId,
          reason: "新建订单补录销售费用",
          confirmationNote: frozen.confirmationNote.trim(),
          dueDate: frozen.dueDate || null,
          lines: data.items.map((i: any) => ({
            orderItemId: i.id,
            orderedQty: i.orderedQty,
            unitPrice: i.unitPrice,
          })),
          expenses: frozen.expenses.map((e: any) => ({
            title: e.title.trim(),
            amount: e.amount.trim(),
            note: e.note.trim(),
          })),
        });
        const fresh = await utils.crmSalesOrder.get.fetch(
          { id },
          { staleTime: 0 },
        );
        if (writable()) {
          setOrder(fresh);
          setForm(__sv2_form(fresh));
          setError("订单已创建，销售费用已保存。");
          __sv2_receipt(identity.storageScope, null);
        }
      } catch (err: any) {
        if (writable()) {
          setForm({ ...__sv2_form(data), expenses: frozen.expenses });
          setError(
            "订单已创建，但销售费用未保存，请打开订单补录。当前已转为该订单编辑态；" +
              __sv2_error(err),
          );
        }
      }
    } else {
      setError("订单已创建。");
      __sv2_receipt(identity.storageScope, null);
    }
    setPending(null);
    onChanged("业务订单已创建：" + result.orderNumber);
  };
  const submit = async () => {
    if (!writable() || running.current || readonly) return;
    if (!pending && errors.length) {
      setError(errors.join("；"));
      return;
    }
    if (!isNew && !pending && !reason.trim()) {
      setError("请填写修改原因（最多200字）");
      return;
    }
    let operation = pending;
    if (!operation) {
      if (isNew) {
        operation = {
          kind: form.source === "demand" ? "createDemand" : "create",
          payload: __sv2_payload(form, createId),
          frozen: JSON.parse(JSON.stringify(form)),
        };
      } else {
        operation = {
          kind: "revise",
          payload: {
            id: order.id,
            version: order.version,
            requestId: reviseId.current,
            reason: reason.trim(),
            ...(form.orderDate && form.orderDate !== __sv2_date(order.createdAt)
              ? { orderDate: form.orderDate }
              : {}),
            dueDate: form.dueDate || null,
            confirmationNote: form.confirmationNote.trim(),
            ...(form.salesTaxMode ? { salesTaxMode: form.salesTaxMode } : {}),
            ...(form.customerId !== order.customerId
              ? { customerId: form.customerId }
              : {}),
            ...((order.shipments ?? []).some(
              (s: any) =>
                form.shipmentDates?.[s.id] &&
                form.shipmentDates[s.id] !== __sv2_date(s.createdAt),
            )
              ? {
                  shipmentDates: (order.shipments ?? [])
                    .filter(
                      (s: any) =>
                        form.shipmentDates?.[s.id] &&
                        form.shipmentDates[s.id] !== __sv2_date(s.createdAt),
                    )
                    .map((s: any) => ({
                      shipmentId: s.id,
                      shippedAt: form.shipmentDates[s.id],
                    })),
                }
              : {}),
            lines: form.lines.map((l: any) => ({
              orderItemId: l.orderItemId,
              orderedQty: Number(l.qty),
              unitPrice: l.price.trim(),
            })),
            expenses: form.expenses.map((e: any) => ({
              title: e.title.trim(),
              amount: e.amount.trim(),
              note: e.note.trim(),
            })),
          },
        };
      }
    }
    running.current = true;
    setBusy(true);
    setPending(operation);
    if (operation.kind !== "revise")
      __sv2_createDraft(identity.storageScope, operation);
    setError("");
    try {
      const result = await (
        operation.kind === "create"
          ? create
          : operation.kind === "createDemand"
            ? createDemand
            : revise
      ).mutateAsync(operation.payload);
      if (!writable()) return;
      if (operation.kind !== "revise") {
        await finish(result, operation.frozen);
      } else {
        setPending(null);
        setReview(false);
        await refresh();
        setError(
          result.replayed
            ? "已返回此前保存结果。"
            : "保存修改成功，利润与提成已重算。",
        );
        onChanged("订单已更新");
        __sv2_receipt(identity.storageScope, null);
      }
    } catch (err: any) {
      if (writable()) {
        setError(__sv2_error(err));
        if (__sv2_definite(err)) {
          setPending(null);
          if (operation.kind !== "revise")
            __sv2_createDraft(identity.storageScope, null);
        }
      }
    } finally {
      running.current = false;
      if (writable()) setBusy(false);
    }
  };
  const close = () => {
    if (busy) return;
    if (pending) {
      setError("保存结果尚未确认，请先重试原请求核验，不可丢弃请求标识。");
      return;
    }
    if (
      ((isNew &&
        (form.lines.length || form.expenses.length || form.confirmationNote)) ||
        (!isNew && diffs.length)) &&
      !globalThis.confirm("修改尚未保存，确认放弃并关闭？")
    )
      return;
    onClose();
  };
  const action = async (kind: any, payload: any) => {
    if (!writable() || running.current || readonly) return;
    if (diffs.length) {
      setError("请先保存订单修改，再登记收款或出货。");
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      await (
        kind === "payment"
          ? payment
          : kind === "cancel"
            ? cancel
            : kind === "allocate"
              ? allocate
              : shipment
      ).mutateAsync(payload);
      if (writable()) {
        await refresh();
        setPayOpen(false);
        setShipOpen(false);
        setCancelOpen(false);
        setError("操作成功。");
        onChanged("订单已更新");
      }
    } catch (err: any) {
      if (writable()) setError(__sv2_error(err));
    } finally {
      running.current = false;
      if (writable()) setBusy(false);
    }
  };
  const payRequest = __sv2_React.useRef<any>(null),
    shipRequest = __sv2_React.useRef<any>(null);
  const addLot = (lot: any) => {
    if (locked) return;
    const lotData = { ...lot, qty: "", consumedQty: 0 };
    if (typeof picker === "number" && form.lines[picker]) {
      const row = form.lines[picker];
      if (
        row.allocations.length &&
        [row.partNumber, row.brand ?? "", row.pkg ?? "", row.dc ?? ""].join(
          "|",
        ) !==
          [lot.partNumber, lot.brand ?? "", lot.pkg ?? "", lot.dc ?? ""].join(
            "|",
          )
      ) {
        setError(
          "同一行多批次必须料号、品牌、封装、DC完全一致；不同物料请添加新行。",
        );
        return;
      }
      if (row.allocations.some((x: any) => x.lotId === lot.lotId)) {
        setError("本行不能重复选择同一批次。");
        return;
      }
      changeLine(picker, {
        ...(!row.allocations.length
          ? {
              partNumber: lot.partNumber,
              brand: lot.brand,
              pkg: lot.pkg,
              dc: lot.dc,
            }
          : {}),
        allocations: [...row.allocations, lotData],
      });
    } else
      change({
        lines: [
          ...form.lines,
          {
            partNumber: lot.partNumber,
            brand: lot.brand,
            pkg: lot.pkg,
            dc: lot.dc,
            qtyUnit: "个",
            qty: "",
            price: "",
            shippedQty: 0,
            allocations: [lotData],
          },
        ],
      });
    setPicker(null);
  };
  const availableFor = (l: any) => {
    if (isNew)
      return (l.allocations ?? []).reduce(
        (n: any, x: any) => n + Number(x.availableQty ?? 0),
        0,
      );
    const byId = new Map(
      [...(lots.data?.items ?? []), ...(lots.data?.selectedItems ?? [])].map(
        (x: any) => [x.lotId, x],
      ),
    );
    const allocations = (order?.companyStockAllocations ?? []).filter(
      (x: any) => x.orderItemId === l.orderItemId,
    );
    if (allocations.some((x: any) => !byId.has(x.lotId))) return "—";
    return allocations.reduce(
      (n: any, x: any) => n + Number(byId.get(x.lotId).availableQty ?? 0),
      0,
    );
  };
  return (
    <__sv2_Dialog
      open={true}
      onOpenChange={(v: any) => {
        if (!v) close();
      }}
    >
      <__sv2_Content
        className="crm-sales-orders-dialog __sv2_scope __sv2_dialog"
        showCloseButton={false}
        onPointerDownOutside={(e: any) => e.preventDefault()}
        onEscapeKeyDown={(e: any) => {
          if (busy || pending) e.preventDefault();
        }}
        aria-describedby="__sv2_desc"
      >
        <style>{__sv2_css}</style>
        <div className="__sv2_dialoghead">
          <__sv2_Header>
            <__sv2_Title>{isNew ? "新建业务订单" : "销售订单详情"}</__sv2_Title>
          </__sv2_Header>
          <div>
            {order ? (
              <__sv2_Button onClick={() => setHistory(true)}>
                记录 {order.audits?.length ?? 0}
              </__sv2_Button>
            ) : null}
            <button
              type="button"
              aria-label="关闭订单弹窗"
              className="__sv2_x"
              onClick={close}
            >
              ×
            </button>
          </div>
        </div>
        <span id="__sv2_desc" className="sr-only">
          统一两栏查看与编辑业务订单
        </span>
        <div className="__sv2_body">
          {read.isError ? (
            <div className="__sv2_alert" role="alert">
              {__sv2_error(read.error)}
              <__sv2_Button onClick={() => read.refetch()}>
                重新读取
              </__sv2_Button>
            </div>
          ) : null}
          {!isNew && !order ? (
            <p role="status">正在读取订单…</p>
          ) : (
            <div className="__sv2_grid">
              <div className="__sv2_left">
                <section className="aui-data-panel __sv2_card">
                  <div className="__sv2_heading">
                    <strong>客户与交付</strong>
                    <div>
                      {isNew ? (
                        <div className="__sv2_segment">
                          <button
                            type="button"
                            className={
                              form.source === "company_stock" ? "on" : ""
                            }
                            disabled={locked}
                            onClick={() =>
                              change({
                                source: "company_stock",
                                salesTaxMode: "tax_included",
                                lines: [],
                                demand: null,
                              })
                            }
                          >
                            公司库存
                          </button>
                          <button
                            type="button"
                            className={form.source === "demand" ? "on" : ""}
                            disabled={locked}
                            onClick={() =>
                              change({
                                source: "demand",
                                salesTaxMode: "",
                                lines: [],
                                demand: null,
                              })
                            }
                          >
                            需求采购
                          </button>
                        </div>
                      ) : (
                        <small>
                          {order.sourceType === "company_stock"
                            ? "公司库存"
                            : "需求采购 · " + (order.demandNo ?? "")}
                        </small>
                      )}
                    </div>
                  </div>
                  <div className="__sv2_meta">
                    <div>
                      <span>订单号：</span>
                      {order?.orderNumber ?? "保存后生成"}
                    </div>
                    <div>
                      <span>状态：</span>
                      {order ? __sv2_status(order) : "新建"}
                    </div>
                    <div>
                      <span>客户：</span>
                      {form.customerName || "请选择客户"}
                      {customerLocked ? (
                        "（锁定）"
                      ) : !locked ? (
                        <button
                          type="button"
                          className="__sv2_link"
                          onClick={() => setCustomerPicker(!customerPicker)}
                        >
                          {form.customerId ? " 更换" : " 选择客户"}
                        </button>
                      ) : null}
                    </div>
                    <div>
                      <span>负责人：</span>
                      {form.owner}
                    </div>
                    <label>
                      <span>下单日期：</span>
                      <__sv2_Input
                        label="下单日期"
                        type="date"
                        value={form.orderDate}
                        disabled={locked}
                        onChange={(v: any) => change({ orderDate: v })}
                      />
                    </label>
                    <label>
                      <span>约定交付：</span>
                      <__sv2_Input
                        label="约定交付日期"
                        type="date"
                        value={form.dueDate}
                        disabled={locked}
                        onChange={(v: any) => change({ dueDate: v })}
                      />
                    </label>
                  </div>
                  {customerPicker && !customerLocked && !locked ? (
                    <div className="__sv2_picker">
                      <__sv2_Customer
                        enabled={enabled && !locked}
                        onQuickCreate={(kw: string) => {
                          setCustomerCreateSeed(kw);
                          setCustomerCreateOpen(true);
                        }}
                        onSelect={(customer: any) => {
                          if (writable()) {
                            change({
                              customerId: customer.id,
                              customerName: customer.name,
                              lines: isNew ? [] : form.lines,
                            });
                            setCustomerPicker(false);
                          }
                        }}
                      />
                    </div>
                  ) : null}
                </section>
                {isNew && form.source === "demand" ? (
                  <section className="aui-data-panel __sv2_card">
                    <div className="__sv2_heading">
                      <strong>关联需求</strong>
                      <small>沿用客户需求转单</small>
                    </div>
                    <__sv2_Input
                      label="搜索关联需求"
                      value={demandSearch}
                      onChange={setDemandSearch}
                      placeholder="需求号、型号"
                    />
                    {demands.isError ? (
                      <p className="__sv2_red">{__sv2_error(demands.error)}</p>
                    ) : null}
                    {(demands.data?.items ?? []).map((d: any) => (
                      <button
                        type="button"
                        key={d.id}
                        disabled={locked}
                        className="__sv2_demand"
                        onClick={() =>
                          change({
                            demand: d,
                            lines: (d.items ?? [])
                              .filter(
                                (i: any) => Number(i.remainingQty ?? i.qty) > 0,
                              )
                              .map((i: any) => ({
                                ...i,
                                sourceDemandItemId: i.id,
                                qty: String(i.remainingQty ?? i.qty),
                                price: __sv2_trim(
                                  i.agreedUnitPrice ?? i.unitPrice ?? "",
                                ),
                                shippedQty: 0,
                                allocations: [],
                              })),
                          })
                        }
                      >
                        {d.demandNo} · {d.projectName} · {d.items?.length ?? 0}
                        行
                      </button>
                    ))}
                    {form.demand ? (
                      <small>
                        已选 {form.demand.demandNo} · 版本{" "}
                        {form.demand.revision ?? 1}
                      </small>
                    ) : null}
                  </section>
                ) : null}
                <section className="crm-order-section">
                  <div className="__sv2_heading">
                    <strong>订单明细</strong>
                    <div className="__sv2_tax">
                      <span>销售口径</span>
                      <select
                        className="crm-input"
                        aria-label="销售含税口径"
                        disabled={
                          locked ||
                          (!isNew &&
                            !order?.salesTaxMode &&
                            !order?.companyStockAllocated) ||
                          (form.source === "demand" && isNew)
                        }
                        value={form.salesTaxMode}
                        onChange={(e: any) =>
                          change({ salesTaxMode: e.target.value })
                        }
                      >
                        {!form.salesTaxMode ? (
                          <option value="">待核</option>
                        ) : null}
                        <option value="tax_included">含税</option>
                        <option value="tax_excluded">未税</option>
                      </select>
                      <span>税率</span>
                      <input
                        className="crm-input"
                        aria-label="销售税率"
                        value="13"
                        disabled
                        title="后端现行固定13%"
                      />
                      <span>%</span>
                    </div>
                  </div>
                  {isNew && form.source === "company_stock" ? (
                    <div className="__sv2_lotbar">
                      <__sv2_Input
                        label="输入料号搜索库存"
                        value={lotSearch}
                        disabled={locked || !form.customerId}
                        onChange={(v: any) => {
                          setLotSearch(v);
                          setLotKeyword(v);
                          setLotPage(1);
                          setPicker("new");
                        }}
                        placeholder="输入料号，选择批次自动带出品牌 / DC"
                      />
                      <__sv2_Button
                        disabled={locked || !form.customerId}
                        onClick={() => {
                          setPicker("new");
                          setLotKeyword(lotSearch);
                          setLotPage(1);
                        }}
                      >
                        ＋ 添加物料
                      </__sv2_Button>
                    </div>
                  ) : null}
                  {picker !== null && !locked ? (
                    <div className="__sv2_picker">
                      <div className="__sv2_heading">
                        <strong>选择公司库存批次</strong>
                        <button
                          type="button"
                          className="__sv2_link"
                          onClick={() => setPicker(null)}
                        >
                          收起
                        </button>
                      </div>
                      {typeof picker === "number" ? (
                        <__sv2_Input
                          label="批次搜索料号"
                          value={lotSearch}
                          onChange={(v: any) => {
                            setLotSearch(v);
                            setLotKeyword(v);
                            setLotPage(1);
                          }}
                          placeholder="料号 / 品牌 / DC"
                        />
                      ) : null}
                      {lots.isError ? (
                        <p role="alert" className="__sv2_red">
                          {__sv2_error(lots.error)}
                        </p>
                      ) : null}
                      {lots.isFetching ? (
                        <p>正在读取可售批次…</p>
                      ) : (
                        (lots.data?.items ?? []).map((l: any) => (
                          <button
                            type="button"
                            key={l.lotId}
                            className="__sv2_lot"
                            onClick={() => addLot(l)}
                          >
                            <strong>{l.partNumber}</strong>
                            <span>
                              {l.brand} / DC {l.dc || "—"} / 批次 #{l.lotId} /
                              入库 #{l.inboundOrderId}
                            </span>
                            <b>可售 {l.availableQty}</b>
                          </button>
                        ))
                      )}
                      <div className="__sv2_heading">
                        <__sv2_Button
                          disabled={lotPage <= 1}
                          onClick={() => setLotPage(lotPage - 1)}
                        >
                          上一页
                        </__sv2_Button>
                        <small>共 {lots.data?.total ?? 0} 个批次</small>
                        <__sv2_Button
                          disabled={lotPage * 20 >= (lots.data?.total ?? 0)}
                          onClick={() => setLotPage(lotPage + 1)}
                        >
                          下一页
                        </__sv2_Button>
                      </div>
                    </div>
                  ) : null}
                  <div className="__sv2_tw">
                    <table className="__sv2_table __sv2_items">
                      <thead>
                        <tr>
                          <th>型号 / 品牌 / 批次</th>
                          <th>可售</th>
                          <th>已出</th>
                          <th>销售数量</th>
                          <th>销售单价</th>
                          <th>金额</th>
                          <th>操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {form.lines.length ? (
                          form.lines.map((l: any, k: any) => {
                            const cost =
                                l.unitCost ?? l.allocations?.[0]?.unitCost,
                              priceValid = __sv2_PRICE.test(String(l.price)),
                              qtyValid = /^\d+$/.test(String(l.qty));
                            return (
                              <tr key={l.orderItemId ?? k}>
                                <td>
                                  <strong>{l.partNumber}</strong>
                                  <small>
                                    {[l.brand, l.pkg, l.dc ? "DC " + l.dc : ""]
                                      .filter(Boolean)
                                      .join(" / ")}
                                  </small>
                                  {(l.allocations ?? []).map(
                                    (x: any, j: any) => (
                                      <div
                                        className="__sv2_allocation"
                                        key={x.lotId}
                                      >
                                        <small>
                                          批次 #{x.lotId}
                                          {isNew
                                            ? " · 可售 " + x.availableQty
                                            : " · 预留 " + (x.reservedQty ?? 0)}
                                        </small>
                                        {isNew ? (
                                          <>
                                            <__sv2_Input
                                              label={
                                                "第" +
                                                (k + 1) +
                                                "行批次" +
                                                (j + 1) +
                                                "分配数量"
                                              }
                                              inputMode="numeric"
                                              value={x.qty}
                                              disabled={locked}
                                              onChange={(v: any) =>
                                                changeLine(k, {
                                                  allocations:
                                                    l.allocations.map(
                                                      (y: any, n: any) =>
                                                        n === j
                                                          ? { ...y, qty: v }
                                                          : y,
                                                    ),
                                                })
                                              }
                                            />
                                            <button
                                              type="button"
                                              className="__sv2_link"
                                              disabled={locked}
                                              onClick={() =>
                                                changeLine(k, {
                                                  allocations:
                                                    l.allocations.filter(
                                                      (_: any, n: any) =>
                                                        n !== j,
                                                    ),
                                                })
                                              }
                                            >
                                              移除批次
                                            </button>
                                          </>
                                        ) : null}
                                      </div>
                                    ),
                                  )}
                                  {cost != null ? (
                                    <small className="__sv2_blue">
                                      单件成本（含采购费用）
                                      {__sv2_money(cost, 4)}
                                      {priceValid
                                        ? " · 单件差价 " +
                                          __sv2_money(
                                            __sv2_micro(l.price) -
                                              __sv2_micro(cost),
                                            4,
                                          )
                                        : ""}
                                    </small>
                                  ) : null}
                                  {isNew && form.source === "company_stock" ? (
                                    <button
                                      type="button"
                                      className="__sv2_link"
                                      disabled={locked}
                                      onClick={() => {
                                        setPicker(k);
                                        setLotSearch(l.partNumber);
                                        setLotKeyword(l.partNumber);
                                        setLotPage(1);
                                      }}
                                    >
                                      ＋ 分配更多同物料批次
                                    </button>
                                  ) : null}
                                </td>
                                <td className="__sv2_n">
                                  {form.source === "company_stock"
                                    ? availableFor(l)
                                    : "—"}
                                </td>
                                <td className="__sv2_n">{l.shippedQty ?? 0}</td>
                                <td>
                                  <__sv2_Input
                                    label={"第" + (k + 1) + "行销售数量"}
                                    inputMode="numeric"
                                    value={l.qty}
                                    disabled={locked}
                                    onChange={(v: any) =>
                                      changeLine(k, {
                                        qty: v,
                                        ...(isNew && l.allocations.length === 1
                                          ? {
                                              allocations: [
                                                { ...l.allocations[0], qty: v },
                                              ],
                                            }
                                          : {}),
                                      })
                                    }
                                  />
                                </td>
                                <td>
                                  <__sv2_Input
                                    label={"第" + (k + 1) + "行销售单价"}
                                    inputMode="decimal"
                                    value={l.price}
                                    disabled={locked}
                                    onChange={(v: any) =>
                                      changeLine(k, { price: v })
                                    }
                                  />
                                </td>
                                <td className="__sv2_n">
                                  {priceValid && qtyValid
                                    ? __sv2_money(
                                        __sv2_micro(l.price) * BigInt(l.qty),
                                      )
                                    : "—"}
                                </td>
                                <td>
                                  {isNew ? (
                                    <button
                                      type="button"
                                      className="__sv2_link"
                                      disabled={locked}
                                      onClick={() =>
                                        change({
                                          lines: form.lines.filter(
                                            (_: any, j: any) => j !== k,
                                          ),
                                        })
                                      }
                                    >
                                      移除
                                    </button>
                                  ) : (
                                    <small title="现有改单接口不支持增删物料">
                                      —
                                    </small>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        ) : (
                          <tr>
                            <td colSpan={7} className="__sv2_muted">
                              {form.source === "company_stock"
                                ? "请先选择公司库存批次"
                                : "请选择关联需求"}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                    <div className="__sv2_total">
                      <span>{form.lines.length} 行物料</span>
                      <span>
                        合计 <b>{totals.qty}</b> 件
                      </span>
                      <span>
                        金额 <b>{__sv2_money(totals.sales)}</b>
                      </span>
                    </div>
                  </div>
                </section>
                <__sv2_Expenses
                  rows={form.expenses}
                  disabled={locked}
                  onChange={(expenses: any) => change({ expenses })}
                />
                <details
                  className="crm-sales-orders-fold __sv2_note"
                  open={isNew ? true : undefined}
                >
                  <summary>客户确认说明</summary>
                  <textarea
                    className="crm-input"
                    aria-label="客户确认说明"
                    maxLength={500}
                    value={form.confirmationNote}
                    disabled={locked}
                    onChange={(e: any) =>
                      change({ confirmationNote: e.target.value })
                    }
                    placeholder="如：客户微信确认型号、数量、销售单价及交期"
                  />
                </details>
                {shipOpen &&
                !isNew &&
                !readonly &&
                order &&
                order.sourceType !== "company_stock" &&
                !order.companyStockAllocated ? (
                  <section className="aui-data-panel __sv2_card">
                    <div className="__sv2_heading">
                      <strong>需求采购订单交付</strong>
                      <small>沿用原批次分配 / 预留 / 出货流程</small>
                    </div>
                    <__sv2_StockDelivery
                      order={order}
                      enabled={enabled && !busy && !diffs.length}
                      onSaved={async () => {
                        await refresh();
                        setShipOpen(false);
                        onChanged("出货已登记");
                      }}
                      onAllocated={async () => {
                        await refresh();
                        onChanged("公司库存已分配");
                      }}
                      onDirtyChange={() => {}}
                      onBusyChange={setBusy}
                      onCancel={() => setShipOpen(false)}
                    />
                  </section>
                ) : null}
                {isNew ? (
                  <label className="__sv2_confirmed">
                    <input
                      type="checkbox"
                      aria-label="客户已确认"
                      checked={form.customerConfirmed}
                      disabled={locked}
                      onChange={(e: any) =>
                        change({ customerConfirmed: e.target.checked })
                      }
                    />{" "}
                    客户已确认数量、销售价格与交期{" "}
                    <span className="__sv2_red">*</span>
                  </label>
                ) : null}
              </div>
              <aside className="__sv2_side">
                <__sv2_Finance
                  finance={finance}
                  totals={totals}
                  estimated={estimated}
                />
                {preview.isError ? (
                  <small className="__sv2_muted">
                    利润预估暂不可用，保存后以服务器结果为准。
                  </small>
                ) : null}
                <section className="aui-data-panel __sv2_card">
                  <div className="__sv2_heading">
                    <strong>收款</strong>
                    {!isNew && !readonly && !(order && __sv2_complete(order)) ? (
                      <button
                        type="button"
                        className="__sv2_link"
                        disabled={busy}
                        onClick={() => setPayOpen(!payOpen)}
                      >
                        登记收款 ›
                      </button>
                    ) : null}
                  </div>
                  <small>
                    {order?.paymentStatus === "monthly"
                      ? "月结登记"
                      : order && __sv2_paid(order) > 0n
                        ? "已收 " + __sv2_money(__sv2_paid(order))
                        : "未收款"}
                  </small>
                  <div className="__sv2_bar">
                    <i
                      style={{
                        width:
                          order && __sv2_micro(order.totalAmount) > 0n
                            ? Number(
                                __sv2_div(
                                  __sv2_paid(order) * 10000n,
                                  __sv2_micro(order.totalAmount),
                                ),
                              ) /
                                100 +
                              "%"
                            : "0%",
                      }}
                    />
                  </div>
                  <div className="__sv2_three">
                    <div>
                      <span>应收</span>
                      <b>{__sv2_money(totals.sales)}</b>
                    </div>
                    <div>
                      <span>已收</span>
                      <b>{__sv2_money(order ? __sv2_paid(order) : 0n)}</b>
                    </div>
                    <div>
                      <span>待收</span>
                      <b className="__sv2_red">
                        {__sv2_money(
                          totals.sales === null
                            ? null
                            : totals.sales! - (order ? __sv2_paid(order) : 0n) >
                                0n
                              ? totals.sales! - (order ? __sv2_paid(order) : 0n)
                              : 0n,
                        )}
                      </b>
                    </div>
                  </div>
                  <div className="__sv2_records">
                    {order?.payments?.map((x: any) => (
                      <p key={x.id}>
                        {x.paymentDate}{" "}
                        {
                          ({ bank: "对公转账", cash: "现金", monthly: "月结" } as Record<string, string>)[
                            x.method
                          ]
                        }{" "}
                        {__sv2_money(x.amount)}
                        {x.note ? " · " + x.note : ""}
                      </p>
                    ))}
                  </div>
                  {payOpen && !readonly && order ? (
                    <div className="__sv2_inline">
                      <select
                        className="crm-input"
                        aria-label="收款方式"
                        value={pay.method}
                        disabled={busy}
                        onChange={(e: any) =>
                          setPay({ ...pay, method: e.target.value })
                        }
                      >
                        <option value="bank">对公转账</option>
                        <option value="cash">现金</option>
                        <option value="monthly">月结</option>
                      </select>
                      <__sv2_Input
                        label="收款金额"
                        value={pay.amount}
                        disabled={busy}
                        onChange={(v: any) => {
                          payRequest.current = null;
                          setPay({ ...pay, amount: v });
                        }}
                      />
                      <__sv2_Input
                        label="收款日期"
                        type="date"
                        value={pay.date}
                        disabled={busy}
                        onChange={(v: any) => setPay({ ...pay, date: v })}
                      />
                      <__sv2_Input
                        label="收款备注"
                        value={pay.note}
                        disabled={busy}
                        onChange={(v: any) => setPay({ ...pay, note: v })}
                      />
                      <__sv2_Button
                        primary
                        disabled={busy}
                        onClick={() => {
                          if (
                            !__sv2_PRICE.test(pay.amount) ||
                            __sv2_micro(pay.amount) <= 0n
                          ) {
                            setError("请输入有效的正数收款金额，最多4位小数。");
                            return;
                          }
                          payRequest.current ??= {
                            id: order.id,
                            version: order.version,
                            requestId: __sv2_id(),
                            method: pay.method,
                            amount: pay.amount,
                            paymentDate: pay.date,
                            note: pay.note,
                          };
                          action("payment", payRequest.current);
                        }}
                      >
                        确认收款
                      </__sv2_Button>
                    </div>
                  ) : null}
                </section>
                <section className="aui-data-panel __sv2_card">
                  <div className="__sv2_heading">
                    <strong>出货</strong>
                    {!isNew &&
                    !readonly &&
                    !(order && __sv2_complete(order)) &&
                    order?.shippedQty < order?.orderedQty ? (
                      <button
                        type="button"
                        className="__sv2_link"
                        disabled={busy}
                        onClick={() => setShipOpen(!shipOpen)}
                      >
                        登记出货 ›
                      </button>
                    ) : null}
                  </div>
                  <small>
                    {order?.shippedQty > 0
                      ? "已出 " + order.shippedQty
                      : "未出货"}{" "}
                    / {totals.qty}
                  </small>
                  <div className="__sv2_bar">
                    <i
                      style={{
                        width: totals.qty
                          ? Math.min(
                              100,
                              ((order?.shippedQty ?? 0) / totals.qty) * 100,
                            ) + "%"
                          : "0%",
                        background: "#059669",
                      }}
                    />
                  </div>
                  <div className="__sv2_three">
                    <div>
                      <span>订购</span>
                      <b>{totals.qty}</b>
                    </div>
                    <div>
                      <span>已出</span>
                      <b>{order?.shippedQty ?? 0}</b>
                    </div>
                    <div>
                      <span>待出</span>
                      <b>
                        {Math.max(0, totals.qty - (order?.shippedQty ?? 0))}
                      </b>
                    </div>
                  </div>
                  <div className="__sv2_records">
                    {order?.shipments?.map((s: any, idx: number) => (
                      <div key={s.id} className="__sv2_ship_row">
                        {!locked ? (
                          <__sv2_Input
                            label={"出货时间" + (idx + 1)}
                            type="date"
                            className="crm-input __sv2_ship_date"
                            value={
                              form.shipmentDates?.[s.id] ??
                              __sv2_date(s.createdAt)
                            }
                            onChange={(v: any) =>
                              change({
                                shipmentDates: {
                                  ...(form.shipmentDates ?? {}),
                                  [s.id]: v,
                                },
                              })
                            }
                          />
                        ) : (
                          <span>{__sv2_date(s.createdAt)}</span>
                        )}
                        <span>
                          {s.deliveryMethod === "pickup"
                            ? "自提"
                            : s.expressCo + " " + s.expressNo}{" "}
                          ·{" "}
                          {s.items
                            .map((x: any) => x.partNumber + "×" + x.qty)
                            .join("，")}
                        </span>
                      </div>
                    ))}
                  </div>
                  {shipOpen && !readonly && order ? (
                    <div className="__sv2_inline">
                      {order.companyStockAllocated ||
                      order.sourceType === "company_stock" ? (
                        <>
                          <select
                            className="crm-input"
                            aria-label="出货方式"
                            value={ship.method}
                            disabled={busy}
                            onChange={(e: any) =>
                              setShip({ ...ship, method: e.target.value })
                            }
                          >
                            <option value="pickup">自提</option>
                            <option value="express">快递</option>
                          </select>
                          {ship.method === "express" ? (
                            <>
                              <__sv2_Input
                                label="快递公司"
                                value={ship.company}
                                onChange={(v: any) =>
                                  setShip({ ...ship, company: v })
                                }
                              />
                              <__sv2_Input
                                label="快递单号"
                                value={ship.number}
                                onChange={(v: any) =>
                                  setShip({ ...ship, number: v })
                                }
                              />
                            </>
                          ) : null}
                          {order.companyStockAllocations
                            .filter((x: any) => x.reservedQty > 0)
                            .map((x: any) => (
                              <label key={x.id}>
                                {
                                  order.items.find(
                                    (i: any) => i.id === x.orderItemId,
                                  )?.partNumber
                                }{" "}
                                · 批次 #{x.lotId} · 待出 {x.reservedQty}
                                <__sv2_Input
                                  label={"批次" + x.lotId + "出货数量"}
                                  value={ship.qty[x.id] ?? ""}
                                  disabled={busy}
                                  onChange={(v: any) => {
                                    shipRequest.current = null;
                                    setShip({
                                      ...ship,
                                      qty: { ...ship.qty, [x.id]: v },
                                    });
                                  }}
                                />
                              </label>
                            ))}
                          <__sv2_Button
                            primary
                            disabled={busy}
                            onClick={() => {
                              const allocations =
                                order.companyStockAllocations.filter(
                                  (x: any) => Number(ship.qty[x.id]) > 0,
                                );
                              if (
                                !allocations.length ||
                                allocations.some(
                                  (x: any) =>
                                    !/^[1-9]\d*$/.test(ship.qty[x.id]) ||
                                    Number(ship.qty[x.id]) > x.reservedQty,
                                )
                              ) {
                                setError(
                                  "请选择出货数量，须为正整数且不超过批次待出数量。",
                                );
                                return;
                              }
                              if (
                                ship.method === "express" &&
                                (!ship.company.trim() || !ship.number.trim())
                              ) {
                                setError("请填写快递公司和快递单号。");
                                return;
                              }
                              shipRequest.current ??= {
                                id: order.id,
                                version: order.version,
                                requestId: __sv2_id(),
                                deliveryMethod: ship.method,
                                expressCo: ship.company,
                                expressNo: ship.number,
                                note: "",
                                items: allocations.map((x: any) => ({
                                  orderItemId: x.orderItemId,
                                  lotId: x.lotId,
                                  qty: Number(ship.qty[x.id]),
                                })),
                              };
                              action("shipment", shipRequest.current);
                            }}
                          >
                            确认出货
                          </__sv2_Button>
                        </>
                      ) : (
                        <p className="__sv2_muted">
                          需求订单尚未分配公司库存，请沿用原客户需求的采购/交付流程。当前不伪造批次或库存。
                        </p>
                      )}
                    </div>
                  ) : null}
                </section>
              </aside>
            </div>
          )}
        </div>
        <div className="__sv2_footer">
          <div className="__sv2_footnote">
            {error ? (
              <div role="alert" className="__sv2_red">
                {error}
              </div>
            ) : readonly ? (
              "订单" + __sv2_status(order) + "，仅可查看"
            ) : errors.length ? (
              errors[0]
            ) : diffs.length ? (
              "已修改 " + diffs.length + " 项"
            ) : (
              ""
            )}
          </div>
          {order && !readonly ? (
            <__sv2_Button
              danger
              disabled={
                locked || __sv2_paid(order) > 0n || order.shippedQty > 0
              }
              title={
                __sv2_paid(order) > 0n || order.shippedQty > 0
                  ? "已有收款或出货，不能取消订单"
                  : ""
              }
              onClick={() => setCancelOpen(true)}
            >
              取消订单
            </__sv2_Button>
          ) : null}
          <__sv2_Button disabled={busy || !!pending} onClick={close}>
            关闭
          </__sv2_Button>
          {!readonly ? (
            <>
              <__sv2_Button
                primary
                disabled={
                  busy || !enabled || (!pending && !isNew && !diffs.length)
                }
                onClick={() => {
                  if (pending) {
                    submit();
                    return;
                  }
                  if (errors.length) {
                    setError(errors.join("；"));
                    return;
                  }
                  if (isNew) submit();
                  else {
                    setReason("");
                    setReview(true);
                  }
                }}
              >
                {busy
                  ? "保存中…"
                  : pending
                    ? "重试原请求"
                    : isNew
                      ? "保存订单"
                      : "保存修改"}
              </__sv2_Button>
            </>
          ) : null}
        </div>
        {review ? (
          <__sv2_Dialog
            open={true}
            onOpenChange={(v: any) => {
              if (!v && !busy) setReview(false);
            }}
          >
            <__sv2_Content
              className="__sv2_scope __sv2_review"
              aria-describedby="__sv2_review_desc"
            >
              <__sv2_Header>
                <__sv2_Title>确认修改业务订单</__sv2_Title>
              </__sv2_Header>
              <p id="__sv2_review_desc" className="__sv2_muted">
                {order.orderNumber} · {order.customerName}
              </p>
              <div className="__sv2_tw">
                <table className="__sv2_table">
                  <thead>
                    <tr>
                      <th>项目</th>
                      <th>原值</th>
                      <th>新值</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diffs.map((d: any, k: any) => (
                      <tr key={k}>
                        <td>{d[0]}</td>
                        <td className="__sv2_old">{d[1]}</td>
                        <td>
                          <b>{d[2]}</b>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="__sv2_impact">
                <p>
                  订单金额 {__sv2_money(order.totalAmount)} →{" "}
                  {__sv2_money(totals.sales)}；待收{" "}
                  {__sv2_money(__sv2_due(order))} →{" "}
                  {__sv2_money(totals.sales! - (order ? __sv2_paid(order) : 0n))}
                </p>
                {__sv2_known(order) ? (
                  (() => {
                    const prevProfit = __sv2_orderProfit(order);
                    return (
                      <p>
                        毛利 {__sv2_money(prevProfit?.gross)} →{" "}
                        {finance ? __sv2_money(finance.gross) : "待核算"}；提成{" "}
                        {__sv2_money(prevProfit?.com)} →{" "}
                        {finance ? __sv2_money(finance.com) : "待核算"}；净利润{" "}
                        {__sv2_money(prevProfit?.net)} →{" "}
                        {finance ? __sv2_money(finance.net) : "待核算"}
                      </p>
                    );
                  })()
                ) : null}
                {form.lines.map((l: any) => {
                  const delta = Number(l.qty) - l.orderedQty;
                  return delta && order.companyStockAllocated ? (
                    <p key={l.orderItemId}>
                      {l.partNumber}：{delta > 0 ? "追加" : "释放"}预留{" "}
                      {Math.abs(delta)} 件；已出货不变。
                    </p>
                  ) : null;
                })}
              </div>
              <label>
                修改原因 <span className="__sv2_red">*</span>
                <__sv2_Input
                  label="修改原因"
                  value={reason}
                  maxLength={200}
                  disabled={busy}
                  onChange={setReason}
                  placeholder="如：客户调整数量、单价或费用"
                />
              </label>
              {error ? (
                <p role="alert" className="__sv2_red">
                  {error}
                </p>
              ) : null}
              <div className="__sv2_reviewfoot">
                <__sv2_Button disabled={busy} onClick={() => setReview(false)}>
                  返回修改
                </__sv2_Button>
                <__sv2_Button
                  primary
                  disabled={busy || !reason.trim() || errors.length > 0}
                  onClick={submit}
                >
                  {busy ? "保存中…" : "确认保存"}
                </__sv2_Button>
              </div>
            </__sv2_Content>
          </__sv2_Dialog>
        ) : null}
        {cancelOpen ? (
          <__sv2_Dialog open={true} onOpenChange={setCancelOpen}>
            <__sv2_Content className="__sv2_scope __sv2_review">
              <__sv2_Header>
                <__sv2_Title>确认取消销售订单？</__sv2_Title>
              </__sv2_Header>
              <p>取消后释放库存预留且订单只读。已有收款或出货不得取消。</p>
              <__sv2_Input
                label="取消原因"
                value={cancelReason}
                maxLength={500}
                onChange={setCancelReason}
              />
              <__sv2_Button
                danger
                disabled={busy || !cancelReason.trim()}
                onClick={() =>
                  action("cancel", {
                    id: order.id,
                    version: order.version,
                    reason: cancelReason.trim(),
                  })
                }
              >
                确认取消订单
              </__sv2_Button>
            </__sv2_Content>
          </__sv2_Dialog>
        ) : null}
        {history ? (
          <div
            className="__sv2_sheet"
            role="dialog"
            aria-label="记录时间线"
          >
            <header>
              <strong>记录 · {order.orderNumber}</strong>
              <button
                type="button"
                aria-label="关闭记录"
                className="__sv2_x"
                onClick={() => setHistory(false)}
              >
                ×
              </button>
            </header>
            <div>
              {(order.audits ?? []).map((x: any) => {
                const parsed = __sv2_parseAuditNote(x.note);
                const structured: any[] = Array.isArray(x.changes)
                  ? x.changes
                  : [];
                return (
                  <article key={x.id}>
                    <small>
                      {String(x.createdAt).replace("T", " ").slice(0, 16)} ·{" "}
                      {x.actorName}
                    </small>
                    <strong>
                      {({
                        created: "创建订单",
                        revised: "修改订单",
                        payment: "登记收款",
                        shipment: "登记出货",
                        cancelled: "取消订单",
                        expenses: "销售费用",
                      } as Record<string, string>)[x.action] ?? x.action}
                    </strong>
                    {structured.length ? (
                      <ul className="__sv2_audit_list">
                        {structured.map((c: any, idx: number) => (
                          <li key={idx}>
                            <span>{c.field}：</span>
                            <s className="__sv2_old">{c.before}</s> →{" "}
                            <b>{c.after}</b>
                          </li>
                        ))}
                      </ul>
                    ) : parsed.items.length ? (
                      <ul className="__sv2_audit_list">
                        {parsed.items.map((item: string, idx: number) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    ) : null}
                    {x.reason || parsed.reason ? (
                      <div className="__sv2_audit_reason">
                        原因：{x.reason || parsed.reason}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </div>
        ) : null}
        {customerCreateOpen ? (
          <__sv2_Dialog
            open={true}
            onOpenChange={(v: any) => {
              if (!v) setCustomerCreateOpen(false);
            }}
          >
            <__sv2_Content
              className="__sv2_scope __sv2_customer_create_modal"
              showCloseButton={false}
              onPointerDownOutside={(e: any) => e.preventDefault()}
            >
              <div className="__sv2_dialoghead">
                <__sv2_Header>
                  <__sv2_Title>录入客户</__sv2_Title>
                </__sv2_Header>
                <button
                  type="button"
                  aria-label="关闭录入客户弹窗"
                  className="__sv2_x"
                  onClick={() => setCustomerCreateOpen(false)}
                >
                  ×
                </button>
              </div>
              <div className="__sv2_customer_create_body">
                <__sv2_CustomerCreateForm
                  initialName={customerCreateSeed}
                  showSaveAndContinue={false}
                  onCollapse={() => setCustomerCreateOpen(false)}
                  onDiscarded={() => setCustomerCreateOpen(false)}
                  onStateChange={() => {}}
                  onSaved={({ id, name }) => {
                    if (writable()) {
                      change({
                        customerId: id,
                        customerName: name || customerCreateSeed,
                        lines: isNew ? [] : form.lines,
                      });
                      setCustomerCreateOpen(false);
                      setCustomerPicker(false);
                      setCustomerCreateSeed("");
                      void utils.customer?.list?.invalidate?.();
                    }
                  }}
                />
              </div>
            </__sv2_Content>
          </__sv2_Dialog>
        ) : null}
      </__sv2_Content>
    </__sv2_Dialog>
  );
}


const __sv2_css = ".__sv2_scope {\n  font-size: 13px;\n  color: #334155;\n  min-width: 0;\n}\n.__sv2_scope * {\n  box-sizing: border-box;\n}\n.__sv2_scope .crm-input {\n  border: 1px solid #cbd5e1;\n  border-radius: 6px;\n  background: #fff;\n  padding: 0 8px;\n  height: 32px;\n  min-width: 0;\n  font-size: 13px;\n  color: #0f172a;\n}\n.__sv2_scope .crm-input:disabled {\n  background: #f8fafc;\n  color: #64748b;\n}\n.__sv2_scope button:disabled {\n  opacity: 0.45;\n  cursor: not-allowed;\n}\n.__sv2_scope .__sv2_btn {\n  height: 32px;\n  padding: 0 12px;\n  font-size: 13px;\n  background: #fff;\n  white-space: nowrap;\n  border-radius: 6px;\n}\n.__sv2_scope .__sv2_primary {\n  background: #185fa5;\n  color: white;\n  border-color: #185fa5;\n}\n.__sv2_scope .__sv2_danger {\n  color: #dc2626;\n  border-color: #fecaca;\n  background: white;\n}\n.__sv2_scope .__sv2_link {\n  background: none;\n  border: 0;\n  color: #185fa5;\n  cursor: pointer;\n  font-size: 12px;\n  padding: 2px 0;\n}\n.__sv2_scope .__sv2_x {\n  font-size: 22px;\n  color: #64748b;\n  background: none;\n  border: 0;\n  padding: 0 6px;\n  cursor: pointer;\n}\n.__sv2_scope small {\n  font-size: 12px;\n  color: #64748b;\n}\n.__sv2_scope .__sv2_muted {\n  color: #94a3b8;\n}\n.__sv2_scope .__sv2_red {\n  color: #dc2626;\n}\n.__sv2_scope .__sv2_green {\n  color: #059669;\n}\n.__sv2_scope .__sv2_amber {\n  color: #b45309;\n}\n.__sv2_scope .__sv2_blue {\n  color: #185fa5;\n}\n.__sv2_scope .__sv2_n {\n  text-align: right;\n  font-variant-numeric: tabular-nums;\n  white-space: nowrap;\n}\n.__sv2_scope .__sv2_alert {\n  padding: 12px;\n  border: 1px solid #fecaca;\n  background: #fef2f2;\n  color: #b91c1c;\n  border-radius: 6px;\n}\n.__sv2_scope .__sv2_toolbar {\n  display: flex;\n  gap: 8px;\n  padding: 8px;\n  margin-bottom: 10px;\n  border: 1px solid #e2e8f0;\n  border-radius: 8px;\n  background: #fff;\n}\n.__sv2_toolbar > input {\n  width: 360px;\n}\n.__sv2_toolbar > button:last-child {\n  margin-left: auto;\n}\n.__sv2_scope .__sv2_summary {\n  display: flex;\n  gap: 24px;\n  padding: 12px 16px;\n  background: #fff;\n  border: 1px solid #e2e8f0;\n  border-radius: 8px;\n  margin-bottom: 8px;\n  align-items: center;\n}\n.__sv2_summary > div {\n  display: flex;\n  align-items: baseline;\n  gap: 12px;\n}\n.__sv2_summary b {\n  font-size: 19px;\n  color: #185fa5;\n  font-variant-numeric: tabular-nums;\n}\n.__sv2_summary > small {\n  margin-left: auto;\n}\n.__sv2_scope .__sv2_tabs {\n  display: flex;\n  gap: 4px;\n  border-bottom: 1px solid #e2e8f0;\n  margin-bottom: 8px;\n  align-items: center;\n}\n.__sv2_tabs button {\n  border: 0;\n  background: none;\n  color: #64748b;\n  padding: 10px 20px;\n  cursor: pointer;\n  border-bottom: 2px solid transparent;\n}\n.__sv2_tabs button.on {\n  border-color: #185fa5;\n  color: #185fa5;\n  font-weight: 600;\n}\n.__sv2_tabs small {\n  margin-left: auto;\n}\n.__sv2_scope .__sv2_listwrap {\n  overflow: auto;\n  border: 1px solid #e2e8f0;\n  border-radius: 7px;\n  background: white;\n}\n.__sv2_scope .__sv2_list {\n  width: 100%;\n  min-width: 1120px;\n  border-collapse: collapse;\n}\n.__sv2_list th {\n  font-size: 12px;\n  text-align: left;\n  background: #f8fafc;\n  color: #475569;\n  font-weight: 500;\n  height: 34px;\n  padding: 8px;\n}\n.__sv2_list td {\n  padding: 10px 8px;\n  border-top: 1px solid #e2e8f0;\n  vertical-align: middle;\n  font-size: 13px;\n}\n.__sv2_list td:first-child {\n  min-width: 150px;\n}\n.__sv2_list td:nth-child(2) {\n  max-width: 180px;\n}\n.__sv2_list td:nth-child(3) {\n  max-width: 190px;\n}\n.__sv2_list td > small {\n  display: block;\n  margin-top: 3px;\n}\n.__sv2_scope .__sv2_order {\n  color: #185fa5;\n  font-weight: 600;\n  text-align: left;\n  border: 0;\n  background: none;\n  cursor: pointer;\n}\n.__sv2_scope .__sv2_actions {\n  white-space: nowrap;\n  text-align: right;\n}\n.__sv2_actions button {\n  background: none;\n  border: 0;\n  border-right: 1px solid #e2e8f0;\n  color: #185fa5;\n  padding: 0 6px;\n  cursor: pointer;\n}\n.__sv2_actions button:last-child {\n  border: 0;\n}\n.__sv2_scope .__sv2_empty {\n  text-align: center;\n  padding: 40px;\n  color: #94a3b8;\n}\n.__sv2_scope .__sv2_pagination {\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  margin: 12px 0 32px;\n  color: #94a3b8;\n}\n.__sv2_pagination > div {\n  display: flex;\n  align-items: center;\n  gap: 12px;\n}\n.__sv2_scope.__sv2_dialog {\n  width: calc(100vw - 32px) !important;\n  max-width: 1100px !important;\n  height: auto;\n  max-height: 90vh !important;\n  display: flex !important;\n  flex-direction: column;\n  gap: 0;\n  padding: 0 !important;\n  overflow: hidden !important;\n  border-radius: 8px;\n  background: white;\n}\n.__sv2_dialoghead {\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  padding: 16px 16px 0;\n  gap: 12px;\n}\n.__sv2_dialoghead h2 {\n  font-size: 16px;\n  font-weight: 600;\n  color: #0f172a;\n}\n.__sv2_dialoghead > div:last-child {\n  display: flex;\n  gap: 8px;\n  align-items: center;\n}\n.__sv2_body {\n  overflow-y: auto;\n  min-height: 0;\n  flex: 1;\n  padding: 12px 16px 10px;\n}\n.__sv2_grid {\n  display: grid;\n  grid-template-columns: minmax(0, 1fr) 290px;\n  gap: 12px;\n  align-items: start;\n}\n.__sv2_left {\n  min-width: 0;\n}\n.__sv2_side {\n  position: sticky;\n  top: 0;\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n}\n.__sv2_scope .__sv2_card {\n  padding: 12px;\n  border: 1px solid #e2e8f0;\n  border-radius: 8px;\n  background: white;\n  min-width: 0;\n  margin-bottom: 0;\n}\n.__sv2_left > .crm-order-section,\n.__sv2_left > .__sv2_card {\n  margin-bottom: 14px;\n}\n.__sv2_heading {\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  gap: 8px;\n  margin-bottom: 8px;\n}\n.__sv2_heading strong {\n  font-weight: 600;\n  color: #0f172a;\n}\n.__sv2_meta {\n  display: grid;\n  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);\n  gap: 10px 16px;\n  align-items: center;\n}\n.__sv2_meta > div,\n.__sv2_meta > label {\n  display: flex;\n  align-items: center;\n  gap: 4px;\n  flex-wrap: wrap;\n  min-height: 30px;\n}\n.__sv2_meta span {\n  color: #64748b;\n  white-space: nowrap;\n}\n.__sv2_meta input {\n  width: 155px;\n}\n.__sv2_tax {\n  display: flex;\n  gap: 5px;\n  align-items: center;\n  font-size: 12px;\n  color: #64748b;\n}\n.__sv2_tax select {\n  width: 65px;\n}\n.__sv2_tax input {\n  width: 44px;\n  text-align: right;\n}\n.__sv2_scope .__sv2_tw {\n  border: 1px solid #e2e8f0;\n  border-radius: 7px;\n  overflow: auto;\n  background: white;\n}\n.__sv2_table {\n  width: 100%;\n  border-collapse: collapse;\n  font-size: 13px;\n}\n.__sv2_table th {\n  text-align: left;\n  padding: 7px 8px;\n  background: #f8fafc;\n  font-size: 12px;\n  color: #475569;\n  font-weight: 500;\n  white-space: nowrap;\n  border-bottom: 1px solid #e2e8f0;\n}\n.__sv2_table td {\n  vertical-align: top;\n  padding: 8px;\n  border-top: 1px solid #f1f5f9;\n}\n.__sv2_items th:nth-child(1) {\n  width: 35%;\n}\n.__sv2_items th:nth-child(4),\n.__sv2_items th:nth-child(5) {\n  width: 90px;\n}\n.__sv2_items th:nth-child(7) {\n  width: 42px;\n}\n.__sv2_items td > small,\n.__sv2_items td:first-child > small {\n  display: block;\n  margin-top: 4px;\n  white-space: normal;\n}\n.__sv2_items input {\n  width: 100%;\n  min-width: 68px;\n  text-align: right;\n}\n.__sv2_items td:first-child {\n  min-width: 180px;\n}\n.__sv2_items td:first-child strong {\n  overflow-wrap: anywhere;\n  font-weight: 600;\n  color: #0f172a;\n}\n.__sv2_allocation {\n  display: flex;\n  gap: 4px;\n  align-items: center;\n  flex-wrap: wrap;\n  margin-top: 4px;\n}\n.__sv2_allocation input {\n  max-width: 70px;\n  min-width: 0;\n  height: 25px !important;\n}\n.__sv2_total {\n  display: flex;\n  gap: 16px;\n  justify-content: flex-end;\n  padding: 8px 10px;\n  background: #f8fafc;\n  border-top: 1px solid #e2e8f0;\n  color: #64748b;\n  font-size: 12px;\n}\n.__sv2_total b {\n  color: #0f172a;\n}\n.__sv2_exp th:nth-child(1) {\n  width: 26%;\n}\n.__sv2_exp th:nth-child(2) {\n  width: 19%;\n}\n.__sv2_exp th:nth-child(4) {\n  width: 44px;\n}\n.__sv2_exp input {\n  width: 100%;\n}\n.__sv2_exp td:nth-child(2) input {\n  text-align: right;\n}\n.__sv2_scope .__sv2_invalid {\n  border-color: #dc2626;\n  box-shadow: 0 0 0 2px #fee2e2;\n}\n.__sv2_lotbar {\n  display: flex;\n  gap: 8px;\n  margin-bottom: 8px;\n}\n.__sv2_lotbar input {\n  flex: 1;\n  width: 0;\n}\n.__sv2_picker {\n  padding: 8px;\n  border: 1px solid #cbd5e1;\n  border-radius: 7px;\n  background: #f8fafc;\n  margin-bottom: 8px;\n  max-height: 330px;\n  overflow: auto;\n}\n.__sv2_lot {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 8px;\n  width: 100%;\n  text-align: left;\n  border: 0;\n  border-bottom: 1px solid #e2e8f0;\n  background: white;\n  padding: 9px;\n  cursor: pointer;\n}\n.__sv2_lot:hover {\n  background: #f1f5f9;\n}\n.__sv2_lot span {\n  font-size: 12px;\n  color: #64748b;\n}\n.__sv2_lot b {\n  margin-left: auto;\n  white-space: nowrap;\n}\n.__sv2_kv {\n  display: flex;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 4px 0;\n  font-variant-numeric: tabular-nums;\n}\n.__sv2_kv b {\n  color: #0f172a;\n  font-weight: 500;\n}\n.__sv2_sub {\n  display: block;\n  text-align: right;\n  font-size: 11px !important;\n  color: #94a3b8 !important;\n  margin-bottom: 4px;\n}\n.__sv2_gross {\n  display: flex;\n  justify-content: space-between;\n  align-items: baseline;\n  border-top: 1px dashed #e2e8f0;\n  padding-top: 6px;\n  margin-top: 4px;\n  font-weight: 600;\n}\n.__sv2_gross b {\n  font-size: 14px;\n  color: #0f172a;\n}\n.__sv2_net {\n  display: flex;\n  justify-content: space-between;\n  align-items: baseline;\n  border-top: 1px solid #e2e8f0;\n  padding-top: 8px;\n  margin-top: 6px;\n  font-weight: 600;\n}\n.__sv2_net b {\n  font-size: 20px;\n  color: #185fa5;\n}\n.__sv2_com {\n  display: flex;\n  justify-content: space-between;\n  padding: 6px 8px;\n  margin: 6px 0;\n  background: #f1f6fc;\n  border-radius: 6px;\n}\n.__sv2_tiers {\n  display: grid;\n  grid-template-columns: repeat(3, 1fr);\n  gap: 4px;\n  margin: 6px 0;\n}\n.__sv2_tiers div {\n  padding: 3px;\n  border: 1px solid #eef2f6;\n  background: #f8fafc;\n  border-radius: 5px;\n  text-align: center;\n  font-size: 11px;\n  color: #94a3b8;\n}\n.__sv2_tiers div.on {\n  background: #e8f0fe;\n  border-color: #c9dbf3;\n  color: #185fa5;\n  font-weight: 600;\n}\n.__sv2_three {\n  display: grid;\n  grid-template-columns: repeat(3, 1fr);\n  border: 1px solid #eef2f6;\n  border-radius: 6px;\n  overflow: hidden;\n  margin-top: 6px;\n}\n.__sv2_three div {\n  text-align: center;\n  padding: 6px 2px;\n  border-left: 1px solid #eef2f6;\n}\n.__sv2_three div:first-child {\n  border: 0;\n}\n.__sv2_three span {\n  display: block;\n  color: #94a3b8;\n  font-size: 11px;\n}\n.__sv2_three b {\n  font-size: 13px;\n  font-variant-numeric: tabular-nums;\n}\n.__sv2_bar {\n  height: 3px;\n  background: #eef2f6;\n  border-radius: 2px;\n  margin-top: 6px;\n  overflow: hidden;\n}\n.__sv2_bar i {\n  display: block;\n  height: 100%;\n  background: #185fa5;\n  max-width: 100%;\n}\n.__sv2_records {\n  font-size: 12px;\n  line-height: 18px;\n  color: #64748b;\n  margin-top: 6px;\n  overflow-wrap: anywhere;\n}\n.__sv2_records p {\n  margin: 0 0 4px;\n}\n.__sv2_ship_row {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 6px;\n  margin-bottom: 6px;\n}\n.__sv2_ship_date {\n  width: 126px !important;\n  height: 26px !important;\n  padding: 0 6px !important;\n  font-size: 12px !important;\n}\n.__sv2_audit_list {\n  list-style: none;\n  margin: 4px 0 0;\n  padding: 6px 8px;\n  background: #f8fafc;\n  border-radius: 6px;\n  font-size: 12px;\n  line-height: 19px;\n  color: #334155;\n}\n.__sv2_audit_list li + li {\n  margin-top: 2px;\n}\n.__sv2_audit_reason {\n  margin-top: 4px;\n  font-size: 11px;\n  color: #64748b;\n}\n.__sv2_scope.__sv2_customer_create_modal {\n  width: calc(100vw - 32px) !important;\n  max-width: 920px !important;\n  max-height: 90vh !important;\n  padding: 0 !important;\n  overflow: hidden !important;\n  display: flex !important;\n  flex-direction: column;\n}\n.__sv2_customer_create_body {\n  overflow-y: auto;\n  flex: 1;\n}\n.__sv2_inline {\n  display: grid;\n  gap: 6px;\n  margin-top: 8px;\n  border-top: 1px dashed #e2e8f0;\n  padding-top: 8px;\n}\n.__sv2_inline input {\n  width: 100%;\n}\n.__sv2_note {\n  margin-top: 8px;\n}\n.__sv2_note summary {\n  cursor: pointer;\n  color: #334155;\n}\n.__sv2_note textarea {\n  width: 100%;\n  height: 84px !important;\n  padding: 8px !important;\n  margin-top: 6px;\n}\n.__sv2_confirmed {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  margin-top: 8px;\n}\n.__sv2_segment {\n  display: flex;\n  gap: 4px;\n}\n.__sv2_segment button {\n  height: 28px;\n  padding: 0 8px;\n  border: 1px solid #cbd5e1;\n  border-radius: 6px;\n  background: #fff;\n  font-size: 12px;\n  cursor: pointer;\n}\n.__sv2_segment button.on {\n  background: #185fa5;\n  color: #fff;\n  border-color: #185fa5;\n}\n.__sv2_footer {\n  display: flex;\n  align-items: center;\n  justify-content: flex-end;\n  gap: 8px;\n  padding: 12px 16px;\n  border-top: 1px solid #f1f5f9;\n  background: #fff;\n  flex-shrink: 0;\n}\n.__sv2_footnote {\n  margin-right: auto;\n  font-size: 12px;\n  color: #64748b;\n  max-width: 480px;\n  overflow-wrap: anywhere;\n}\n.__sv2_scope.__sv2_review {\n  width: 560px;\n  max-width: calc(100vw - 32px);\n  max-height: 90vh;\n  overflow: auto;\n  padding: 16px;\n  gap: 12px;\n}\n.__sv2_review input {\n  width: 100%;\n  margin-top: 4px;\n}\n.__sv2_reviewfoot {\n  display: flex;\n  justify-content: flex-end;\n  gap: 8px;\n}\n.__sv2_review .__sv2_table th:first-child {\n  width: 28%;\n}\n.__sv2_review .__sv2_table td {\n  overflow-wrap: anywhere;\n}\n.__sv2_old {\n  color: #94a3b8;\n  text-decoration: line-through;\n}\n.__sv2_impact {\n  border: 1px solid #fde68a;\n  background: #fffbeb;\n  border-radius: 6px;\n  padding: 8px 10px;\n  color: #92400e;\n  font-size: 12px;\n  line-height: 20px;\n}\n.__sv2_impact p {\n  margin: 0;\n}\n.__sv2_sheet {\n  position: fixed;\n  top: 0;\n  right: 0;\n  bottom: 0;\n  width: 380px;\n  max-width: 90vw;\n  z-index: 80;\n  background: white;\n  box-shadow: -10px 0 30px #0f172a26;\n  display: flex;\n  flex-direction: column;\n}\n.__sv2_sheet header {\n  padding: 14px 16px;\n  border-bottom: 1px solid #f1f5f9;\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n}\n.__sv2_sheet > div {\n  overflow: auto;\n  padding: 14px 16px;\n}\n.__sv2_sheet article {\n  position: relative;\n  border-left: 2px solid #e2e8f0;\n  margin-left: 4px;\n  padding: 0 0 14px 16px;\n}\n.__sv2_sheet article:before {\n  content: \"\";\n  position: absolute;\n  top: 4px;\n  left: -6px;\n  width: 10px;\n  height: 10px;\n  border-radius: 50%;\n  background: #185fa5;\n  border: 2px solid white;\n}\n.__sv2_sheet article small,\n.__sv2_sheet article strong {\n  display: block;\n}\n.__sv2_sheet article p {\n  background: #f8fafc;\n  padding: 6px 8px;\n  font-size: 12px;\n  line-height: 19px;\n  margin-top: 4px;\n  border-radius: 6px;\n}\n.__sv2_demand {\n  display: block;\n  width: 100%;\n  text-align: left;\n  background: #fff;\n  border: 1px solid #e2e8f0;\n  padding: 8px;\n  border-radius: 5px;\n  margin-top: 6px;\n  color: #185fa5;\n  cursor: pointer;\n}\n@media (max-width: 850px) {\n  .__sv2_grid {\n    grid-template-columns: minmax(0, 1fr);\n  }\n  .__sv2_side {\n    position: static;\n  }\n  .__sv2_summary {\n    flex-wrap: wrap;\n    gap: 10px !important;\n  }\n  .__sv2_summary > small {\n    margin-left: 0 !important;\n  }\n  .__sv2_tabs button {\n    padding: 10px;\n  }\n  .__sv2_meta {\n    grid-template-columns: 1fr;\n  }\n  .__sv2_footer {\n    flex-wrap: wrap;\n  }\n  .__sv2_footnote {\n    max-width: 100%;\n    width: 100%;\n  }\n  .__sv2_toolbar > input {\n    width: 180px;\n  }\n  .__sv2_tabs small {\n    display: none;\n  }\n}\n";
