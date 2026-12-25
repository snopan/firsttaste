// The takeaway ordering page, at /takeaway/. The customer picks dishes at
// takeaway prices, gives a name and phone number, and pays on the phone
// (Apple Pay, Google Pay or a card, through Stripe). Paying only holds the
// money: the card is charged once the POS takes the order and prints it in
// the kitchen. If the restaurant can't take it, the hold is let go. Then
// the page shows the order's number until it is ready to collect.
//
// The cart, the name and phone, and the orders placed from this phone are
// kept in localStorage, so a reload (or the phone locking) comes back to
// them. The payment's client secret is never saved: the relay hands it out
// again while the order is unpaid.
//
// The menu, the dish sheet and the cart work as on the table page,
// ../order/app.js; keep the two in step.

const BRAND = "頭啖湯 Carnegie";
const BRAND_EN = "First Taste";
const LANGS = [["en", "English"], ["zh", "中文"]];
// LANG_SHORT is the chosen language as shown beside the globe.
const LANG_SHORT = { en: "EN", zh: "中文" };
// Orders older than this drop out of the history, unless still live.
const HISTORY_MS = 12 * 60 * 60 * 1000;
// An unpaid order is reused while the cart stays the same, but not for
// longer than this: the relay lets go of unpaid orders after 30 minutes.
const REUSE_MS = 20 * 60 * 1000;
// The relay's API: see ../order/app.js. Keep in step with connect-src in
// index.html.
const API = ["localhost", "127.0.0.1"].includes(location.hostname)
  ? "http://localhost:8090/order/"
  : "https://api.firsttaste.com.au/order/";
// Mirrors cleanContact in the relay.
const MAX_NAME = 40;
const MAX_PHONE = 20;

const app = document.getElementById("app");
const store = scopedStorage("tw:");

// What the page shows. view is one of: loading, unavailable, menu, cart,
// pay (paying for orderId), status (one order), orders (the history).
let state = {
  lang: initialLang(),
  view: "loading",
  menu: null,
  publishableKey: "",
  reason: "",
  cart: loadCart(), // cartKey → { itemId, options, qty }; see cartKey
  contact: store.get("contact") ?? { name: "", phone: "" },
  orders: loadHistory(), // orders placed from this phone, newest first
  orderId: "", // the order the status and pay views show
  sheet: null, // the dish being looked at: { itemId, qty, inCart, picks }
  langMenu: false,
  notice: "",
  busy: false,
};

// The client secret of each unpaid order, as the relay last gave it. Kept
// in memory only.
const secrets = new Map();

function start() {
  const returning = returnedFromPayment();
  for (const o of state.orders) if (isLive(o.status)) follow(o.id);
  if (returning !== null) {
    show({ view: "status", orderId: returning });
    return loadTakeaway({ then: null });
  }
  // Coming back to a live order shows its number straight away.
  const latest = state.orders.find(isShown);
  if (latest !== undefined && isLive(latest.status)) {
    show({ view: "status", orderId: latest.id });
    return loadTakeaway({ then: null });
  }
  render();
  loadTakeaway();
}

// A payment that left the page (some banks' checks do) comes back to
// ?order=ID, with redirect_status from Stripe. It returns the order's id.
function returnedFromPayment() {
  const params = new URLSearchParams(location.search);
  const id = params.get("order");
  if (id === null) return null;
  history.replaceState(null, "", location.pathname);
  const ok = params.get("redirect_status") !== "failed";
  remember({ id, ...(findOrder(id) === undefined ? { status: "awaiting-payment" } : {}), ...(ok ? { confirming: true } : {}) });
  if (ok) paymentStarted(id);
  follow(id);
  return id;
}

function show(patch) {
  state = { ...state, ...patch };
  store.set("cart", [...state.cart]);
  render();
}

// ---- Language ----

function initialLang() {
  const saved = scopedStorage("qr:").get("lang");
  if (saved === "en" || saved === "zh") return saved;
  return (navigator.language ?? "").toLowerCase().startsWith("zh") ? "zh" : "en";
}

// The language is shared with the table page.
function setLang(lang) {
  scopedStorage("qr:").set("lang", lang);
  show({ lang, langMenu: false });
}

function t(key, ...args) {
  const v = strings[state.lang][key] ?? strings.en[key];
  return typeof v === "function" ? v(...args) : v;
}

function name({ name, nameEn }) {
  return state.lang === "en" && nameEn ? nameEn : name;
}

const strings = {
  en: {
    title: "Takeaway",
    takeaway: "Takeaway",
    loading: "Loading…",
    heroSub: "Order and pay here, then pick up at the counter. We start cooking as soon as you pay.",
    footnote: "Takeaway prices. Pick-up only, as soon as it's ready.",
    soldOut: "Sold out",
    inCart: (n) => `${n} in cart`,
    viewCart: "View cart",
    yourCart: "Your order",
    emptyCart: "Your cart is empty",
    emptyCartSub: "Add a few dishes from the menu.",
    browseMenu: "Browse menu",
    addMore: "Add more items",
    subtotal: "Subtotal",
    total: "Total",
    gst: "Prices include GST",
    yourDetails: "Your details",
    detailsSub: "So we can call you when it's ready.",
    nameLabel: "Name",
    phoneLabel: "Mobile number",
    needName: "Please enter your name.",
    needPhone: "Please enter a phone number we can call.",
    howItWorks: "Your card is only charged once the kitchen accepts your order. If we can't make it, nothing is charged.",
    continuePay: (m) => `Continue to payment · ${m}`,
    sending: "Sending…",
    pay: "Payment",
    payTitle: (m) => `Pay ${m}`,
    payFor: (who) => `Takeaway for ${who}`,
    orCard: "or pay by card",
    payNow: (m) => `Pay ${m}`,
    paying: "Paying…",
    payHeld: "Your card is charged only when the kitchen accepts the order.",
    noStripe: "The payment form couldn't load. Check your connection, or turn off content blockers, then try again.",
    addToCart: (m) => `Add to cart · ${m}`,
    updateCart: (m) => `Update cart · ${m}`,
    removeFromCart: "Remove from cart",
    close: "Close",
    back: "Back",
    less: "One less",
    more: "One more",
    order: "Order",
    yourOrders: "Your orders",
    noOrders: "No orders yet",
    noOrdersSub: "Takeaway orders you place from this phone show up here.",
    items: (n) => (n === 1 ? "1 item" : `${n} items`),
    placedAt: (time) => `Ordered at ${time}`,
    status: {
      "awaiting-payment": "Not paid",
      confirming: "Confirming",
      sending: "Sending",
      paid: "Cooking",
      ready: "Ready",
      collected: "Collected",
      dismissed: "Refunded",
      expired: "Not placed",
      rejected: "Not placed",
      lost: "Unknown",
    },
    confirmingTitle: "Confirming your payment…",
    confirmingSub: "This only takes a moment.",
    unpaidTitle: "Payment not finished",
    unpaidSub: "Your order hasn't been sent yet.",
    finishPaying: (m) => `Pay ${m}`,
    sendingTitle: "Sending your order to the kitchen…",
    sendingSub: "Your payment is held. It's charged once the kitchen accepts the order.",
    numberLead: "Your order number",
    paidTitle: "We're cooking it",
    paidSub: "We'll have it ready soon. Come to the counter and tell us your number.",
    readyTitle: "Ready to collect!",
    readySub: "Come to the counter and give us your number.",
    collectedTitle: "Collected — enjoy!",
    collectedSub: "Thanks for ordering with us.",
    dismissedTitle: "The restaurant cancelled this order",
    dismissedSub: "You've been refunded in full. It can take 5–10 business days to show on your statement.",
    rejectedTitle: "Your order couldn't be placed",
    rejected: {
      "sold-out": "Something in your order just sold out.",
      "unknown-item": "Something in your order is no longer on the menu.",
      "stale-menu": "The menu just changed. Please check your order and try again.",
      closed: "We've just stopped taking online orders.",
      unreachable: "We couldn't reach the kitchen.",
      amount: "The prices just changed. Please check your order and try again.",
      "payment-cancelled": "The payment wasn't finished in time.",
    },
    rejectedOther: "Please try again, or order at the counter.",
    notCharged: "You haven't been charged. If your bank shows a pending amount, it drops off in a few days.",
    lostTitle: "We can't find this order any more",
    lostSub: "If you paid, ask at the counter and give us your name.",
    stepPaid: "Paid",
    stepCooking: "Cooking",
    stepReady: "Ready",
    orderAgain: "Order again",
    backToMenu: "Back to menu",
    orderMore: "Order more",
    allOrders: "All orders",
    liveNumber: (code) => `Order ${code}`,
    liveCooking: "Cooking — tap to see your number",
    liveReady: "Ready to collect!",
    liveSending: "Sending your order",
    liveConfirming: "Confirming your payment",
    paymentPaid: "Paid online",
    paymentHeld: "Held on your card",
    paymentRefunded: "Refunded",
    paymentConfirming: "Confirming",
    paymentUnpaid: "Not paid yet",
    paymentNone: "Not charged",
    unavailable: {
      offline: "Online ordering isn't available right now.",
      closed: "We're not taking online orders right now.",
      "no-payments": "Online ordering isn't open yet.",
      network: "We couldn't reach the restaurant. Check your connection.",
    },
    orderInStore: "You're welcome to order at the counter.",
    tryAgain: "Try again",
    soldOutRemoved: (dish) => `${dish} just sold out and was taken out of your cart.`,
    rateLimited: "Too many orders from this phone. Please order at the counter.",
    tooLarge: "That's a big order! Please call or order at the counter.",
    sendFailed: "Couldn't send your order. Check your connection and try again.",
    paymentFailed: "We couldn't start the payment. Please try again.",
    badContact: "Please check your name and phone number.",
    aDish: "A dish",
    optionsChanged: (dish) => `The choices for ${dish} just changed. Please add it again.`,
    required: "Required",
    optional: "Optional",
    pickOne: "pick one",
    pickAny: "pick any",
    choose: (what) => `Choose ${what}`,
  },
  zh: {
    title: "外卖",
    takeaway: "外卖",
    loading: "加载中…",
    heroSub: "在这里点餐付款，然后到柜台取餐。付款后马上开始制作。",
    footnote: "外卖价格。只限到店自取，做好即可取。",
    soldOut: "已售罄",
    inCart: (n) => `已选 ${n}`,
    viewCart: "查看购物车",
    yourCart: "我的订单",
    emptyCart: "购物车是空的",
    emptyCartSub: "去菜单里挑几道菜吧。",
    browseMenu: "浏览菜单",
    addMore: "继续点菜",
    subtotal: "小计",
    total: "合计",
    gst: "价格已含消费税 (GST)",
    yourDetails: "您的信息",
    detailsSub: "做好后方便联系您。",
    nameLabel: "姓名",
    phoneLabel: "手机号码",
    needName: "请填写姓名。",
    needPhone: "请填写可以联系到您的电话。",
    howItWorks: "厨房接单后才会从您的卡上扣款。如果我们无法制作，不会扣款。",
    continuePay: (m) => `去付款 · ${m}`,
    sending: "发送中…",
    pay: "付款",
    payTitle: (m) => `支付 ${m}`,
    payFor: (who) => `${who} 的外卖`,
    orCard: "或用银行卡支付",
    payNow: (m) => `支付 ${m}`,
    paying: "付款中…",
    payHeld: "厨房接单后才会扣款。",
    noStripe: "付款页面无法加载。请检查网络，或关闭广告拦截后重试。",
    addToCart: (m) => `加入购物车 · ${m}`,
    updateCart: (m) => `更新购物车 · ${m}`,
    removeFromCart: "从购物车删除",
    close: "关闭",
    back: "返回",
    less: "减一份",
    more: "加一份",
    order: "订单",
    yourOrders: "我的订单",
    noOrders: "还没有订单",
    noOrdersSub: "用这部手机下的外卖订单会显示在这里。",
    items: (n) => `${n} 件`,
    placedAt: (time) => `${time} 下单`,
    status: {
      "awaiting-payment": "未付款",
      confirming: "确认中",
      sending: "发送中",
      paid: "制作中",
      ready: "可取餐",
      collected: "已取餐",
      dismissed: "已退款",
      expired: "未下单",
      rejected: "未下单",
      lost: "未知",
    },
    confirmingTitle: "正在确认付款…",
    confirmingSub: "请稍候。",
    unpaidTitle: "还没有付款",
    unpaidSub: "订单还没有发送。",
    finishPaying: (m) => `支付 ${m}`,
    sendingTitle: "正在把订单发到厨房…",
    sendingSub: "款项已预授权，厨房接单后才会扣款。",
    numberLead: "您的取餐号",
    paidTitle: "正在为您制作",
    paidSub: "很快就好。请到柜台报取餐号取餐。",
    readyTitle: "可以取餐了！",
    readySub: "请到柜台报取餐号取餐。",
    collectedTitle: "已取餐，请慢用！",
    collectedSub: "谢谢惠顾。",
    dismissedTitle: "餐厅取消了这个订单",
    dismissedSub: "已全额退款，可能需要 5–10 个工作日到账。",
    rejectedTitle: "无法下单",
    rejected: {
      "sold-out": "订单里有菜品刚售罄。",
      "unknown-item": "订单里有菜品已下架。",
      "stale-menu": "菜单刚更新，请确认订单后重试。",
      closed: "我们刚停止接受网上订单。",
      unreachable: "无法连接厨房。",
      amount: "价格刚更新，请确认订单后重试。",
      "payment-cancelled": "付款没有及时完成。",
    },
    rejectedOther: "请重试，或到柜台点餐。",
    notCharged: "没有扣款。如果银行显示待处理金额，几天内会自动取消。",
    lostTitle: "找不到此订单",
    lostSub: "如已付款，请到柜台报上您的姓名。",
    stepPaid: "已付款",
    stepCooking: "制作中",
    stepReady: "可取餐",
    orderAgain: "重新下单",
    backToMenu: "返回菜单",
    orderMore: "继续点餐",
    allOrders: "全部订单",
    liveNumber: (code) => `订单 ${code}`,
    liveCooking: "制作中，点击查看取餐号",
    liveReady: "可以取餐了！",
    liveSending: "订单发送中",
    liveConfirming: "正在确认付款",
    paymentPaid: "已网上付款",
    paymentHeld: "已预授权",
    paymentRefunded: "已退款",
    paymentConfirming: "确认中",
    paymentUnpaid: "未付款",
    paymentNone: "未扣款",
    unavailable: {
      offline: "网上点餐暂时不可用。",
      closed: "现在暂停接受网上订单。",
      "no-payments": "网上点餐还没有开放。",
      network: "无法连接餐厅，请检查网络。",
    },
    orderInStore: "欢迎到柜台点餐。",
    tryAgain: "重试",
    soldOutRemoved: (dish) => `${dish} 刚售罄，已从购物车删除。`,
    rateLimited: "下单太频繁，请到柜台点餐。",
    tooLarge: "订单数量太多，请致电或到柜台点餐。",
    sendFailed: "订单发送失败，请检查网络后重试。",
    paymentFailed: "无法开始付款，请重试。",
    badContact: "请检查姓名和电话。",
    aDish: "有一道菜",
    optionsChanged: (dish) => `${dish} 的选项刚改了，请重新加入购物车。`,
    required: "必选",
    optional: "可选",
    pickOne: "选一个",
    pickAny: "可多选",
    choose: (what) => `请选${what}`,
  },
};

// ---- Talking to the relay ----

async function api(path, options = {}) {
  const res = await fetch(API + path, {
    ...options,
    cache: "no-store",
    headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.message ?? res.statusText), { status: res.status, body });
  return body;
}

// loadTakeaway fetches the takeaway menu, then shows the view then; with
// then null it only refreshes what the page knows.
async function loadTakeaway({ then = "menu" } = {}) {
  try {
    const tw = await api("api/takeaway");
    if (!tw.available) {
      return show({ reason: tw.reason, menu: null, ...(then === null ? {} : { view: "unavailable" }) });
    }
    show({
      menu: tw.menu, publishableKey: tw.publishableKey, cart: dropMissing(state.cart, tw.menu),
      ...(then === null ? {} : { view: then }),
    });
  } catch {
    if (then !== null) show({ view: "unavailable", reason: "network" });
  }
}

// startPayment sends the order to the relay, which prices it and starts
// its payment, then opens the payment form. The same cart and details
// reuse the order already started, so going back and forth never makes a
// second one.
async function startPayment({ fresh = false } = {}) {
  const contact = cleanContact(state.contact);
  if (contact.error !== "") {
    show({ notice: t(contact.error) });
    document.getElementById(contact.error === "needName" ? "tw-name" : "tw-phone")?.focus();
    return;
  }
  const lines = [...state.cart.values()].map(({ itemId, options, qty }) => ({ itemId, options, qty }));
  const sig = JSON.stringify([lines, contact.name, contact.phone]);
  const placing = store.get("placing");
  const reuse = !fresh && placing?.sig === sig && Date.now() - placing.at < REUSE_MS;
  if (placing !== undefined && !reuse) forget(placing.id);
  const id = reuse ? placing.id : newUUID();
  store.set("placing", { id, sig, at: reuse ? placing.at : Date.now() });
  show({ busy: true, notice: "" });
  try {
    const order = await api("api/takeaway/orders", {
      method: "POST",
      body: JSON.stringify({ id, lines, name: contact.name, phone: contact.phone }),
    });
    remember(order);
    if (order.status !== "awaiting-payment") {
      // Already paid from another tab: show it. An old one the relay gave
      // up on: start afresh.
      if (!isLive(order.status) && reuse) return startPayment({ fresh: true });
      store.remove("placing");
      show({ busy: false, cart: new Map(), view: "status", orderId: id });
      return follow(id);
    }
    show({ busy: false, view: "pay", orderId: id });
    follow(id);
  } catch (err) {
    placeFailed(err);
  }
}

function placeFailed(err) {
  const code = err.body?.error;
  if (code !== undefined) store.remove("placing"); // the relay answered: the next try is a new order
  if (code === "sold-out" || code === "unknown-item" || code === "bad-options") {
    const dish = dishName(err.body.item);
    removeItem(err.body.item);
    show({ busy: false, notice: t(code === "bad-options" ? "optionsChanged" : "soldOutRemoved", dish) });
    return loadTakeaway({ then: "cart" });
  }
  if (code === "unavailable") return show({ busy: false, view: "unavailable", reason: err.body.reason });
  if (code === "bad-contact") return show({ busy: false, notice: t("badContact") });
  if (code === "rate-limited") return show({ busy: false, notice: t("rateLimited") });
  if (code === "too-large") return show({ busy: false, notice: t("tooLarge") });
  if (code === "payment-failed") return show({ busy: false, notice: t("paymentFailed") });
  show({ busy: false, notice: t("sendFailed") });
}

// Mirrors cleanContact in the relay, so a mistake shows before sending.
function cleanContact({ name, phone }) {
  const n = name.trim().replace(/\s+/g, " ");
  const p = phone.trim();
  if (n === "" || [...n].length > MAX_NAME) return { error: "needName" };
  const digits = p.replace(/\D/g, "").length;
  if (!/^[0-9 +\-()]+$/.test(p) || digits < 6 || p.length > MAX_PHONE) return { error: "needPhone" };
  return { error: "", name: n, phone: p };
}

function setContact(field, value) {
  state.contact = { ...state.contact, [field]: value };
  store.set("contact", state.contact);
}

// follow keeps an order up to date until nothing more can happen to it,
// waiting on the relay between changes rather than asking over and over.
const following = new Set();

// A relay that has just restarted (a deploy, a crash) knows no orders until
// the POS reconnects and sends it its own, which takes seconds and at worst
// a minute or two. So "no such order" is only believed once it has lasted
// LOST_AFTER_MS; until then the order shows as it last was.
const LOST_AFTER_MS = 2 * 60_000;

async function follow(id) {
  if (following.has(id)) return;
  following.add(id);
  let wait = ""; // the first look answers at once
  let missingSince = null;
  try {
    while (isLive(findOrder(id)?.status)) {
      try {
        const order = await api(`api/orders/${id}${wait}`);
        // The status seen goes with the next wait, so a change that lands
        // between two requests is not missed.
        wait = `?wait=25&status=${encodeURIComponent(order.status)}`;
        const before = findOrder(id)?.status;
        missingSince = null;
        remember(order);
        arrived({ id, before, now: order.status });
      } catch (err) {
        if (err.status === 404) {
          missingSince ??= Date.now();
          if (Date.now() - missingSince >= LOST_AFTER_MS) {
            remember({ id, status: "lost" });
            show({});
            return;
          }
        }
        await sleep(3000);
      }
    }
  } finally {
    following.delete(id);
  }
}

// arrived shows what changed. Once the relay has the payment, the payment
// form has nothing left to do.
function arrived({ id, before, now }) {
  if (now !== "awaiting-payment" && state.view === "pay" && state.orderId === id) {
    paymentStarted(id);
    return show({ view: "status" });
  }
  if (now === "ready" && before !== "ready") navigator.vibrate?.([200, 100, 200]);
  show({});
}

// Live orders can still change. An unpaid one is live too: the customer
// may yet pay it, or the relay gives up on it.
function isLive(status) {
  return status === "awaiting-payment" || status === "sending" || status === "paid" || status === "ready";
}

// The history leaves out orders the customer never paid for: carts taken
// to the payment form and left there.
function isShown(o) {
  if (o.confirming) return true;
  if (o.status === "awaiting-payment") return false;
  return !(o.status === "rejected" && o.reason === "payment-cancelled");
}

// ---- Paying ----

// payment is the form on the pay view: Stripe's Express Checkout (Apple Pay,
// Google Pay) above its card form. It lives outside render's rebuilding,
// since moving Stripe's frames reloads them; render only patches it.
let payment = null;

function payView() {
  const o = findOrder(state.orderId);
  const secret = secrets.get(state.orderId);
  if (o === undefined || secret === undefined) {
    state.view = "status";
    return statusView();
  }
  // render patches the form while it stays up, so this runs only when
  // the view opens (or the language changes): a fresh form each time.
  payment = buildPayment(o, secret);
  return [header({ back: () => show({ view: "cart", notice: "" }), title: t("pay") }), payment.el];
}

function buildPayment(o, secret) {
  const p = { orderId: o.id, lang: state.lang, busy: false, error: "" };
  p.status = h("p", { class: "notice", hidden: true });
  p.button = h("button", { class: "primary", onclick: () => confirmPayment(p, null) }, t("payNow", money(o.total)));
  p.express = h("div", { class: "express" });
  p.divider = h("p", { class: "or-divider" }, h("span", {}, t("orCard")));
  p.card = h("div", { class: "card-form" });
  p.el = h("div", { class: "page pay" },
    h("div", { class: "pay-head" },
      h("h1", {}, t("payTitle", money(o.total))),
      h("p", { class: "muted" }, t("payFor", o.name ?? state.contact.name)),
    ),
    p.express,
    p.divider,
    p.card,
    p.status,
    h("div", { class: "pay-foot" }, p.button, h("p", { class: "muted small center" }, icon("lock"), " ", t("payHeld"))),
  );
  mountStripe(p, secret);
  return p;
}

function mountStripe(p, secret) {
  if (typeof Stripe !== "function" || state.publishableKey === "") {
    p.error = t("noStripe");
    p.button.disabled = true;
    return patchPayment(p);
  }
  p.stripe = Stripe(state.publishableKey);
  p.elements = p.stripe.elements({
    clientSecret: secret,
    locale: state.lang === "zh" ? "zh" : "en",
    appearance: {
      theme: "stripe",
      variables: { colorPrimary: "#2f6fb3", borderRadius: "12px", fontSizeBase: "16px" },
    },
  });
  const express = p.elements.create("expressCheckout", { buttonHeight: 54 });
  express.on("ready", ({ availablePaymentMethods }) => {
    if (availablePaymentMethods) return;
    p.express.hidden = true;
    p.divider.hidden = true;
  });
  express.on("confirm", (event) => confirmPayment(p, event));
  express.mount(p.express);
  // Wallets are offered above, so the card form leaves them out.
  p.elements.create("payment", { layout: "tabs", wallets: { applePay: "never", googlePay: "never" } }).mount(p.card);
  checkAlreadyPaid(p, secret);
}

// A reload after paying, before the relay heard, would offer the form
// again: Stripe knows it is paid.
async function checkAlreadyPaid(p, secret) {
  const { paymentIntent } = await p.stripe.retrievePaymentIntent(secret).catch(() => ({}));
  if (paymentIntent === undefined || paymentIntent.status === "requires_payment_method") return;
  if (["requires_capture", "processing", "succeeded"].includes(paymentIntent.status)) paid(p.orderId);
}

// confirmPayment asks Stripe for the money, held until the kitchen takes
// the order. event is Express Checkout's, null for the card form.
async function confirmPayment(p, event) {
  if (p.busy) return;
  p.busy = true;
  p.error = "";
  patchPayment(p);
  const { error } = await p.stripe.confirmPayment({
    elements: p.elements,
    confirmParams: { return_url: `${location.origin}${location.pathname}?order=${p.orderId}` },
    redirect: "if_required",
  });
  if (error === undefined) return paid(p.orderId);
  event?.paymentFailed?.({ reason: "fail" });
  p.busy = false;
  // Errors in the card's details show in the form itself.
  p.error = error.type === "validation_error" ? "" : error.message;
  patchPayment(p);
}

// paid: Stripe holds the money. The relay hears from Stripe in a moment;
// until then the order shows as confirming.
function paid(id) {
  remember({ id, confirming: true });
  paymentStarted(id);
  show({ view: "status", orderId: id, cart: new Map() });
  follow(id);
}

// paymentStarted lets go of what was being paid for: the cart becomes a
// new order next time.
function paymentStarted(id) {
  if (store.get("placing")?.id === id) {
    store.remove("placing");
    state.cart = new Map();
  }
  if (payment?.orderId === id) payment = null;
}

function patchPayment(p) {
  const o = findOrder(p.orderId);
  p.button.disabled = p.busy || p.elements === undefined;
  p.button.textContent = p.busy ? t("paying") : t("payNow", money(o?.total));
  p.status.hidden = p.error === "";
  p.status.replaceChildren(icon("alert"), h("span", {}, p.error));
}

// ---- Order history ----

function loadHistory() {
  const cutoff = Date.now() - HISTORY_MS;
  const orders = (store.get("orders") ?? []).filter((o) => isLive(o.status) || Date.parse(o.submittedAt) > cutoff);
  orders.sort(byNewest);
  store.set("orders", orders);
  return orders;
}

// remember records what the relay said about an order. What it no longer
// says (a forgotten order has no lines) is kept from before. The client
// secret goes to secrets, not to storage.
function remember({ clientSecret, ...order }) {
  if (clientSecret) secrets.set(order.id, clientSecret);
  const before = findOrder(order.id) ?? {};
  const merged = { ...before, ...order };
  if (order.lines !== undefined && order.lines.length === 0 && (before.lines ?? []).length > 0) {
    merged.lines = before.lines;
    merged.total = before.total;
  }
  if (merged.status !== "awaiting-payment") delete merged.confirming;
  merged.submittedAt ??= new Date().toISOString();
  saveOrders([merged, ...state.orders.filter((o) => o.id !== order.id)]);
}

function forget(id) {
  const o = findOrder(id);
  if (o === undefined || isShown(o)) return;
  saveOrders(state.orders.filter((x) => x.id !== id));
}

function saveOrders(orders) {
  orders.sort(byNewest);
  state = { ...state, orders };
  store.set("orders", orders);
}

function findOrder(id) {
  return state.orders.find((o) => o.id === id);
}

function byNewest(a, b) {
  return Date.parse(b.submittedAt) - Date.parse(a.submittedAt);
}

// ---- Navigation ----

function goMenu() {
  show({ view: state.menu === null ? "loading" : "menu", notice: "" });
  loadTakeaway();
}

function openOrder(id) {
  show({ view: "status", orderId: id });
  if (isLive(findOrder(id)?.status)) follow(id);
}

// Puts a failed order's dishes back in the cart.
function tryAgain(o) {
  const cart = new Map();
  for (const l of o.lines ?? []) {
    const options = (l.options ?? []).map(({ group, name }) => ({ group, name }));
    cart.set(cartKey(l.itemId, options), { itemId: l.itemId, options, qty: l.qty });
  }
  show({ cart, notice: "" });
  loadTakeaway({ then: cart.size > 0 ? "cart" : "menu" });
}

// ---- Cart (as in ../order/app.js) ----

function loadCart() {
  return new Map(store.get("cart") ?? []);
}

function cartKey(itemId, options) {
  if (options.length === 0) return itemId;
  return itemId + "|" + options.map((o) => `${o.group}\u001f${o.name}`).sort().join("\u001e");
}

function setQty(key, qty) {
  const line = state.cart.get(key);
  if (line === undefined) return;
  if (qty <= 0) state.cart.delete(key);
  else state.cart.set(key, { ...line, qty });
  show({});
}

function addToCart(itemId, options, qty) {
  const key = cartKey(itemId, options);
  const have = state.cart.get(key)?.qty ?? 0;
  state.cart.set(key, { itemId, options, qty: have + qty });
  show({});
}

function removeItem(itemId) {
  for (const [key, line] of state.cart) if (line.itemId === itemId) state.cart.delete(key);
}

function itemQty(itemId) {
  let n = 0;
  for (const line of state.cart.values()) if (line.itemId === itemId) n += line.qty;
  return n;
}

function cartLines() {
  return [...state.cart].flatMap(([key, line]) => {
    const item = findItem(line.itemId);
    const chosen = item === undefined ? null : resolveOptions(item, line.options);
    if (chosen === null) return [];
    const price = chosen.reduce((sum, c) => sum + c.price, item.price);
    return [{ ...item, key, qty: line.qty, chosen, price }];
  });
}

function itemGroups(item) {
  return (item.options ?? []).flatMap((id) => state.menu?.options?.find((g) => g.id === id) ?? []);
}

// Mirrors Menu.Resolve in the relay.
function resolveOptions(item, picked) {
  const groups = itemGroups(item);
  if (groups.length !== (item.options ?? []).length) return null;
  if (picked.some((p) => !groups.some((g) => g.id === p.group))) return null;
  const chosen = [];
  for (const g of groups) {
    const names = picked.filter((p) => p.group === g.id).map((p) => p.name);
    if ((g.required && names.length === 0) || (!g.multiple && names.length > 1)) return null;
    if (names.some((n) => !g.choices.some((c) => c.name === n))) return null;
    for (const c of g.choices) if (names.includes(c.name)) chosen.push({ group: g.id, ...c, price: c.price ?? 0 });
  }
  return chosen;
}

function optionsText(chosen) {
  return chosen.map((c) => (c.price ? `${name(c)} +${money(c.price)}` : name(c))).join(", ");
}

function cartTotal() {
  return cartLines().reduce((sum, l) => sum + l.price * l.qty, 0);
}

function cartCount() {
  return cartLines().reduce((sum, l) => sum + l.qty, 0);
}

function findItem(id) {
  for (const c of state.menu?.categories ?? []) {
    const item = c.items.find((it) => it.id === id);
    if (item !== undefined) return item;
  }
  return undefined;
}

function dropMissing(cart, menu) {
  const items = new Map(menu.categories.flatMap((c) => c.items.filter((it) => !it.soldOut).map((it) => [it.id, it])));
  const saved = state.menu;
  state.menu = menu; // resolveOptions reads the groups from it
  const kept = new Map([...cart].filter(([, line]) => items.has(line.itemId) && resolveOptions(items.get(line.itemId), line.options) !== null));
  state.menu = saved;
  return kept;
}

function dishName(id) {
  const item = findItem(id);
  return item === undefined ? t("aDish") : name(item);
}

function lineCount(o) {
  return (o.lines ?? []).reduce((sum, l) => sum + l.qty, 0);
}

// ---- Rendering ----

let lastView = null;
let menuScroll = 0;

function render() {
  document.documentElement.lang = state.lang === "zh" ? "zh-CN" : "en";
  document.title = `${BRAND} · ${t("title")}`;
  // The payment form is patched, never rebuilt, while it is up.
  if (state.view === "pay" && lastView === "pay" && payment?.orderId === state.orderId && payment.lang === state.lang) {
    patchPayment(payment);
    return renderLangMenu();
  }
  if (lastView === "menu" && state.view !== "menu") menuScroll = scrollY;
  const tabsLeft = document.getElementById("tabs")?.scrollLeft ?? 0;
  const focus = focusedField();

  app.replaceChildren(...viewFor(state.view)().flat().filter((el) => el != null));
  app.className = `view-${state.view}`;

  if (state.view !== lastView) scrollTo(0, state.view === "menu" ? menuScroll : 0);
  const tabs = document.getElementById("tabs");
  if (tabs !== null) tabs.scrollLeft = tabsLeft;
  restoreFocus(focus);
  lastView = state.view;
  updateSpy(false);
  renderSheet();
}

// An order update re-renders the page while the customer may be typing
// their name: keep the caret where it was.
function focusedField() {
  const el = document.activeElement;
  if (!(el instanceof HTMLInputElement) || el.id === "") return null;
  return { id: el.id, start: el.selectionStart, end: el.selectionEnd };
}

function restoreFocus(focus) {
  if (focus === null) return;
  const el = document.getElementById(focus.id);
  if (!(el instanceof HTMLInputElement)) return;
  el.focus({ preventScroll: true });
  el.setSelectionRange(focus.start, focus.end);
}

function viewFor(view) {
  switch (view) {
    case "loading": return loadingView;
    case "unavailable": return unavailableView;
    case "menu": return menuView;
    case "cart": return cartView;
    case "pay": return payView;
    case "status": return statusView;
    case "orders": return ordersView;
  }
  throw new Error(`unknown view ${view}`);
}

function header({ back, title } = {}) {
  return h("header", { class: "top" },
    back === undefined
      ? h("div", { class: "brand" },
          h("span", { class: "brand-name" }, h("span", {}, BRAND), h("span", { class: "brand-en" }, BRAND_EN)),
          h("span", { class: "chip" }, t("takeaway")))
      : h("div", { class: "brand" },
          h("button", { class: "icon-btn", "aria-label": t("back"), onclick: back }, icon("back")),
          h("span", { class: "top-title" }, title)),
    h("div", { class: "top-actions" },
      langMenu(),
      state.view === "orders" || state.view === "pay" ? null : ordersButton()),
  );
}

function langMenu() {
  const open = state.langMenu;
  return h("div", { class: "lang-menu" },
    h("button", {
      class: "icon-btn lang-btn", "aria-label": "Language 语言", "aria-haspopup": "true", "aria-expanded": open ? "true" : "false",
      onclick: () => show({ langMenu: !open }),
    }, icon("globe"), h("span", { class: "lang-current", lang: state.lang === "zh" ? "zh-CN" : "en" }, LANG_SHORT[state.lang])),
    !open ? null : h("ul", { class: "lang-list", role: "menu" },
      ...LANGS.map(([lang, label]) =>
        h("li", {},
          h("button", {
            role: "menuitemradio", "aria-checked": state.lang === lang ? "true" : "false",
            lang: lang === "zh" ? "zh-CN" : "en", onclick: () => setLang(lang),
          }, h("span", {}, label), state.lang === lang ? icon("check") : null),
        ),
      ),
    ),
  );
}

// On the pay view only the language menu is redrawn.
function renderLangMenu() {
  app.querySelector(".lang-menu")?.replaceWith(langMenu());
}

addEventListener("click", (e) => {
  if (state.langMenu && !e.target.closest(".lang-menu")) show({ langMenu: false });
});
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && state.langMenu) show({ langMenu: false });
});

function ordersButton() {
  const live = state.orders.filter((o) => isShown(o) && isLive(o.status)).length;
  return h("button", { class: "icon-btn", "aria-label": t("yourOrders"), onclick: () => show({ view: "orders" }) },
    icon("receipt"),
    live === 0 ? null : h("span", { class: "badge" }, String(live)),
  );
}

function loadingView() {
  return [header(), h("div", { class: "empty" }, h("div", { class: "spinner" }), h("p", { class: "muted" }, t("loading")))];
}

function unavailableView() {
  return [
    header(),
    liveOrderCards(),
    h("div", { class: "empty" },
      h("div", { class: "empty-icon" }, icon("alert")),
      h("h1", {}, t("unavailable")[state.reason] ?? t("unavailable").offline),
      h("p", { class: "muted" }, t("orderInStore")),
      h("button", { class: "secondary", onclick: () => { show({ view: "loading" }); loadTakeaway(); } }, t("tryAgain")),
    ),
  ];
}

// -- Menu --

function menuView() {
  const categories = state.menu.categories.filter((c) => c.items.length > 0);
  return [
    header(),
    h("section", { class: "hero" }, h("p", { class: "muted" }, t("heroSub"))),
    liveOrderCards(),
    categories.length < 2 ? null : h("nav", { class: "tabs", id: "tabs" },
      ...categories.map((c, i) =>
        h("a", { href: `#cat-${i}`, "data-cat": String(i), onclick: (e) => { e.preventDefault(); scrollToCategory(i); } }, name(c)),
      ),
    ),
    ...categories.map((c, i) =>
      h("section", { class: "category", id: `cat-${i}`, "data-cat": String(i) },
        h("h2", {}, name(c)),
        h("ul", { class: "items" }, ...c.items.map(itemRow)),
      ),
    ),
    h("p", { class: "footnote" }, t("footnote")),
    cartButton(),
  ];
}

function liveOrderCards() {
  return state.orders.filter((o) => isShown(o) && isLive(o.status)).map((o) =>
    h("button", { class: cls("live-card", o.status === "ready" && "live-ready"), onclick: () => openOrder(o.id) },
      h("span", { class: "live-icon" }, icon(o.status === "ready" ? "bag" : "clock")),
      h("span", { class: "live-text" },
        h("strong", {}, o.code ? t("liveNumber", o.code) : liveText(o)),
        h("span", {}, o.code ? liveText(o) : ""),
      ),
      icon("chevron"),
    ),
  );
}

function liveText(o) {
  if (o.status === "ready") return t("liveReady");
  if (o.status === "paid") return t("liveCooking");
  if (o.status === "sending") return t("liveSending");
  return t("liveConfirming");
}

function itemRow(item) {
  const qty = itemQty(item.id);
  return h("li", { class: cls("item", item.soldOut && "sold-out", item.image && "has-image") },
    h("button", { class: "item-main", disabled: item.soldOut === true, onclick: () => openSheet(item.id) },
      h("span", { class: "item-text" },
        h("span", { class: "item-name" }, name(item)),
        h("span", { class: "item-price" }, item.soldOut ? t("soldOut") : money(item.price)),
      ),
      item.image ? h("span", { class: "media item-media" }, picture(item.image)) : null,
    ),
    item.soldOut || qty === 0 ? null
      : h("button", { class: "quick-add has-qty", "aria-label": t("inCart", qty), onclick: () => openSheet(item.id) }, String(qty)),
  );
}

function cartButton() {
  const count = cartCount();
  if (count === 0) return null;
  return h("footer", { class: "bar" },
    h("button", { class: "primary cart-btn", onclick: () => show({ view: "cart", notice: "" }) },
      h("span", { class: "cart-count" }, String(count)),
      h("span", {}, t("viewCart")),
      h("span", {}, money(cartTotal())),
    ),
  );
}

// The category tabs follow the scrolling, and scroll the menu when tapped.
let spyQueued = false;
addEventListener("scroll", () => {
  if (spyQueued) return;
  spyQueued = true;
  requestAnimationFrame(() => { spyQueued = false; updateSpy(true); });
}, { passive: true });

let activeCat = -1;
let pinnedUntil = 0;

function updateSpy(smooth) {
  const tabs = document.getElementById("tabs");
  if (state.view !== "menu" || tabs === null) return;
  if (Date.now() < pinnedUntil) return markTab(tabs, activeCat, false);
  const line = tabs.getBoundingClientRect().bottom + 24;
  const sections = [...app.querySelectorAll(".category")];
  let current = 0;
  for (const s of sections) if (s.getBoundingClientRect().top <= line) current = Number(s.dataset.cat);
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) current = sections.length - 1;
  markTab(tabs, current, smooth);
}

function markTab(tabs, i, smooth) {
  let active = null;
  for (const a of tabs.querySelectorAll("a")) {
    const on = Number(a.dataset.cat) === i;
    a.classList.toggle("active", on);
    if (on) active = a;
  }
  if (active !== null && i !== activeCat) {
    tabs.scrollTo({ left: active.offsetLeft - 16, behavior: smooth ? "smooth" : "auto" });
  }
  activeCat = i;
}

function scrollToCategory(i) {
  const section = document.getElementById(`cat-${i}`);
  const tabs = document.getElementById("tabs");
  if (section === null || tabs === null) return;
  const stuckBottom = (document.querySelector(".top")?.offsetHeight ?? 0) + tabs.offsetHeight;
  const top = section.getBoundingClientRect().top + scrollY - stuckBottom - 8;
  pinnedUntil = Date.now() + 1000;
  scrollTo({ top, behavior: "smooth" });
  markTab(tabs, i, true);
}

// -- The dish sheet (as in ../order/app.js) --

let overlay = null;
let sheetEl = null;

function openSheet(itemId) {
  const item = findItem(itemId);
  if (item !== undefined && itemGroups(item).length > 0) {
    state.sheet = { itemId, qty: 1, inCart: false, picks: {} };
    return renderSheet();
  }
  const inCart = state.cart.get(itemId)?.qty;
  state.sheet = { itemId, qty: inCart ?? 1, inCart: inCart !== undefined, picks: {} };
  renderSheet();
}

function pickChoice(group, choice) {
  const picked = state.sheet.picks[group.id] ?? [];
  let next;
  if (group.multiple) next = picked.includes(choice) ? picked.filter((n) => n !== choice) : [...picked, choice];
  else next = picked.includes(choice) && !group.required ? [] : [choice];
  state.sheet.picks = { ...state.sheet.picks, [group.id]: next };
  renderSheet();
}

function sheetPicked() {
  return Object.entries(state.sheet.picks).flatMap(([group, names]) => names.map((name) => ({ group, name })));
}

function optionGroup(group) {
  const picked = state.sheet.picks[group.id] ?? [];
  return h("fieldset", { class: "option-group" },
    h("legend", {},
      h("span", { class: "option-name" }, name(group)),
      h("span", { class: cls("option-rule", group.required && "required") },
        `${t(group.required ? "required" : "optional")} · ${t(group.multiple ? "pickAny" : "pickOne")}`),
    ),
    h("div", { class: "choices" },
      ...group.choices.map((c) =>
        h("button", {
          class: cls("choice", picked.includes(c.name) && "on"),
          "aria-pressed": picked.includes(c.name) ? "true" : "false",
          onclick: () => pickChoice(group, c.name),
        },
          h("span", {}, name(c)),
          c.price ? h("span", { class: "choice-price" }, `+${money(c.price)}`) : null,
        ),
      ),
    ),
  );
}

function closeSheet() {
  state.sheet = null;
  renderSheet();
}

function renderSheet() {
  const item = state.sheet === null ? undefined : findItem(state.sheet.itemId);
  if (item === undefined || item.soldOut || state.view !== "menu") {
    state.sheet = null;
    if (overlay !== null) {
      const closing = overlay;
      overlay = sheetEl = null;
      closing.classList.add("closing");
      setTimeout(() => closing.remove(), 200);
      document.body.classList.remove("locked");
    }
    return;
  }
  if (overlay === null) {
    sheetEl = h("div", { class: "sheet", role: "dialog", "aria-modal": "true" });
    overlay = h("div", { class: "overlay", onclick: (e) => { if (e.target === e.currentTarget) closeSheet(); } }, sheetEl);
    document.body.append(overlay);
    document.body.classList.add("locked");
  }
  const { qty, inCart } = state.sheet;
  const min = inCart ? 0 : 1;
  const setSheetQty = (n) => { state.sheet.qty = Math.max(min, n); renderSheet(); };
  const groups = itemGroups(item);
  const missing = groups.find((g) => g.required && (state.sheet.picks[g.id] ?? []).length === 0);
  const chosen = resolveOptions(item, sheetPicked()) ?? [];
  const unit = chosen.reduce((sum, c) => sum + c.price, item.price);
  const confirm = () => {
    if (groups.length > 0) addToCart(item.id, sheetPicked(), qty);
    else if (inCart) setQty(item.id, qty);
    else addToCart(item.id, [], qty);
    closeSheet();
  };
  sheetEl.setAttribute("aria-label", name(item));
  sheetEl.replaceChildren(
    h("button", { class: "icon-btn sheet-close", "aria-label": t("close"), onclick: closeSheet }, icon("close")),
    item.image ? h("div", { class: "media sheet-media" }, picture(item.image)) : h("div", { class: "sheet-spacer" }),
    h("div", { class: "sheet-body" },
      h("h2", {}, name(item)),
      h("p", { class: "sheet-price" }, money(item.price)),
      ...groups.map(optionGroup),
      h("div", { class: "sheet-qty" },
        h("button", { class: "round", "aria-label": t("less"), disabled: qty <= min, onclick: () => setSheetQty(qty - 1) }, icon("minus")),
        h("span", { class: "sheet-qty-n", "aria-live": "polite" }, String(qty)),
        h("button", { class: "round", "aria-label": t("more"), onclick: () => setSheetQty(qty + 1) }, icon("plus")),
      ),
    ),
    h("div", { class: "sheet-foot" },
      h("button", { class: cls("primary", qty === 0 && "danger"), disabled: missing !== undefined, onclick: confirm },
        missing !== undefined ? t("choose", name(missing))
          : qty === 0 ? t("removeFromCart") : inCart ? t("updateCart", money(unit * qty)) : t("addToCart", money(unit * qty)),
      ),
    ),
  );
}

addEventListener("keydown", (e) => { if (e.key === "Escape" && state.sheet !== null) closeSheet(); });

// -- Cart and details --

function cartView() {
  const lines = cartLines();
  const top = header({ back: goMenu, title: t("yourCart") });
  if (lines.length === 0) {
    return [
      top,
      h("div", { class: "empty" },
        h("div", { class: "empty-icon" }, icon("bag")),
        h("h1", {}, t("emptyCart")),
        h("p", { class: "muted" }, t("emptyCartSub")),
        h("button", { class: "secondary", onclick: goMenu }, t("browseMenu")),
      ),
    ];
  }
  const total = cartTotal();
  return [
    top,
    h("div", { class: "page" },
      state.notice === "" ? null : h("p", { class: "notice" }, icon("alert"), h("span", {}, state.notice)),
      h("ul", { class: "cart-lines" },
        ...lines.map((l) =>
          h("li", { class: "cart-line" },
            l.image ? h("span", { class: "media thumb" }, picture(l.image)) : null,
            h("div", { class: "cart-line-text" },
              h("span", { class: "item-name" }, name(l)),
              l.chosen.length === 0 ? null : h("span", { class: "line-options" }, optionsText(l.chosen)),
              h("span", { class: "muted small" }, money(l.price)),
            ),
            h("div", { class: "cart-line-end" },
              h("span", { class: "line-total" }, money(l.price * l.qty)),
              stepper(l.key, l.qty),
            ),
          ),
        ),
      ),
      h("button", { class: "link add-more", onclick: goMenu }, icon("plus"), t("addMore")),
      h("div", { class: "totals" },
        h("div", { class: "row" }, h("span", {}, t("subtotal")), h("span", {}, money(total))),
        h("div", { class: "row grand" }, h("span", {}, t("total")), h("span", {}, money(total))),
        h("p", { class: "muted small" }, t("gst")),
      ),
      contactForm(),
      h("div", { class: "info-card" }, icon("info"), h("p", {}, t("howItWorks"))),
    ),
    h("footer", { class: "bar" },
      h("button", { class: "primary", disabled: state.busy, onclick: () => startPayment() },
        state.busy ? t("sending") : t("continuePay", money(total)),
      ),
    ),
  ];
}

function contactForm() {
  return h("section", { class: "card contact" },
    h("h2", {}, t("yourDetails")),
    h("p", { class: "muted small" }, t("detailsSub")),
    field({ id: "tw-name", label: t("nameLabel"), value: state.contact.name, onInput: (v) => setContact("name", v),
      attrs: { autocomplete: "name", autocapitalize: "words", maxlength: String(MAX_NAME), enterkeyhint: "next" } }),
    field({ id: "tw-phone", label: t("phoneLabel"), value: state.contact.phone, onInput: (v) => setContact("phone", v),
      attrs: { type: "tel", inputmode: "tel", autocomplete: "tel", maxlength: String(MAX_PHONE), enterkeyhint: "done" } }),
  );
}

function field({ id, label, value, onInput, attrs }) {
  return h("label", { class: "field", for: id },
    h("span", {}, label),
    h("input", { id, value, ...attrs, oninput: (e) => onInput(e.currentTarget.value) }),
  );
}

function stepper(key, qty) {
  return h("span", { class: "stepper" },
    h("button", { "aria-label": t("less"), onclick: () => setQty(key, qty - 1) }, icon(qty === 1 ? "trash" : "minus")),
    h("span", { class: "qty" }, String(qty)),
    h("button", { "aria-label": t("more"), onclick: () => setQty(key, qty + 1) }, icon("plus")),
  );
}

// -- One order --

function statusView() {
  const o = findOrder(state.orderId);
  if (o === undefined) return menuOrLoading();
  return [
    header({ back: goMenu, title: o.code ? `${t("order")} ${o.code}` : t("order") }),
    h("div", { class: "page" },
      statusHero(o),
      ["sending", "paid", "ready"].includes(o.status) || o.confirming ? tracker(o) : null,
      (o.lines ?? []).length === 0 ? null : receipt(o),
    ),
    statusActions(o),
  ];
}

function menuOrLoading() {
  state.view = state.menu === null ? "loading" : "menu";
  return viewFor(state.view)();
}

function statusHero(o) {
  switch (o.status) {
    case "awaiting-payment":
      if (o.confirming) return waitHero(t("confirmingTitle"), t("confirmingSub"));
      return h("div", { class: "hero-status" },
        h("div", { class: "status-icon neutral" }, icon("card")),
        h("h1", {}, t("unpaidTitle")),
        h("p", { class: "muted" }, t("unpaidSub")));
    case "sending":
      return waitHero(t("sendingTitle"), t("sendingSub"));
    case "paid":
      return numberHero(o, { tone: "", title: t("paidTitle"), sub: t("paidSub") });
    case "ready":
      return numberHero(o, { tone: "ready", title: t("readyTitle"), sub: t("readySub") });
    case "collected":
      return h("div", { class: "hero-status" },
        h("div", { class: "status-icon ok" }, icon("check")),
        h("h1", {}, t("collectedTitle")),
        h("p", { class: "muted" }, t("collectedSub")));
    case "dismissed":
      return failHero(t("dismissedTitle"), [o.reason, t("dismissedSub")]);
    case "rejected":
    case "expired":
      return failHero(t("rejectedTitle"), [t("rejected")[o.reason] ?? t("rejectedOther"), t("notCharged")]);
  }
  return failHero(t("lostTitle"), [t("lostSub")], "neutral");
}

function waitHero(title, sub) {
  return h("div", { class: "hero-status" },
    h("div", { class: "spinner" }),
    h("h1", {}, title),
    h("p", { class: "muted" }, sub));
}

// The number the customer gives at the counter, as big as the page allows.
function numberHero(o, { tone, title, sub }) {
  return h("div", { class: cls("hero-status", tone) },
    h("p", { class: "lead" }, t("numberLead")),
    h("div", { class: "code" }, o.code),
    o.name ? h("p", { class: "who" }, o.name) : null,
    h("h1", {}, title),
    h("p", { class: "muted" }, sub));
}

function failHero(title, subs, tone = "bad") {
  return h("div", { class: "hero-status" },
    h("div", { class: `status-icon ${tone}` }, icon(tone === "bad" ? "close" : "info")),
    h("h1", {}, title),
    ...subs.filter(Boolean).map((s) => h("p", { class: "muted" }, s)));
}

// tracker shows where a paid order is: paid, cooking, ready.
function tracker(o) {
  const reached = o.status === "ready" ? 3 : o.status === "paid" ? 1 : 0;
  const steps = [t("stepPaid"), t("stepCooking"), t("stepReady")];
  return h("ol", { class: "tracker" },
    ...steps.map((label, i) =>
      h("li", { class: cls(i < reached && "done", i === reached && "current") },
        h("span", { class: "dot" }, i < reached ? icon("check") : null),
        h("span", { class: "step-label" }, label),
      ),
    ),
  );
}

function receipt(o) {
  return h("div", { class: "card receipt" },
    h("div", { class: "receipt-head" },
      h("span", {}, [o.name, t("placedAt", clock(o.submittedAt))].filter(Boolean).join(" · ")),
      statusPill(o),
    ),
    orderLines(o),
    h("div", { class: "row grand" }, h("span", {}, t("total")), h("span", {}, money(o.total))),
    h("div", { class: "row payment" }, h("span", {}, paymentText(o)), h("span", {}, charged(o) ? money(o.total) : "")),
  );
}

function charged(o) {
  return ["paid", "ready", "collected", "dismissed"].includes(o.status);
}

function paymentText(o) {
  if (o.status === "awaiting-payment") return o.confirming ? t("paymentConfirming") : t("paymentUnpaid");
  if (o.status === "sending") return t("paymentHeld");
  if (o.status === "dismissed") return t("paymentRefunded");
  if (charged(o)) return t("paymentPaid");
  return t("paymentNone");
}

function orderLines(o) {
  return h("ul", { class: "lines" },
    ...(o.lines ?? []).map((l) =>
      h("li", {},
        h("span", { class: "line-qty" }, `${l.qty}×`),
        h("span", { class: "line-name" }, name(l),
          (l.options ?? []).length === 0 ? null : h("span", { class: "line-options" }, optionsText(l.options))),
        h("span", { class: "line-price" }, money(l.price * l.qty)),
      ),
    ),
  );
}

function statusActions(o) {
  if (o.status === "sending" || o.confirming) return null;
  const buttons = [];
  if (o.status === "awaiting-payment" && secrets.has(o.id)) {
    buttons.push(h("button", { class: "primary", onclick: () => show({ view: "pay", orderId: o.id }) }, t("finishPaying", money(o.total))));
  }
  if ((o.status === "rejected" || o.status === "expired") && (o.lines ?? []).length > 0) {
    buttons.push(h("button", { class: "primary", onclick: () => tryAgain(o) }, t("orderAgain")));
  }
  buttons.push(h("button", { class: "secondary", onclick: goMenu }, isLive(o.status) ? t("orderMore") : t("backToMenu")));
  if (state.orders.filter(isShown).length > 1) {
    buttons.push(h("button", { class: "link center", onclick: () => show({ view: "orders" }) }, t("allOrders")));
  }
  return h("footer", { class: "bar" }, h("div", { class: "stack" }, ...buttons));
}

// -- Order history --

function ordersView() {
  const top = header({ back: goMenu, title: t("yourOrders") });
  const orders = state.orders.filter(isShown);
  if (orders.length === 0) {
    return [
      top,
      h("div", { class: "empty" },
        h("div", { class: "empty-icon" }, icon("receipt")),
        h("h1", {}, t("noOrders")),
        h("p", { class: "muted" }, t("noOrdersSub")),
        h("button", { class: "secondary", onclick: goMenu }, t("browseMenu")),
      ),
    ];
  }
  return [top, h("div", { class: "page" }, h("ul", { class: "order-list" }, ...orders.map(orderCard)))];
}

function orderCard(o) {
  const n = lineCount(o);
  return h("li", {},
    h("button", { class: "card order-card", onclick: () => openOrder(o.id) },
      h("div", { class: "order-card-head" },
        h("span", { class: "order-card-title" },
          o.code ? h("strong", {}, `#${o.code}`) : null,
          h("span", { class: "muted" }, clock(o.submittedAt)),
        ),
        statusPill(o),
      ),
      n === 0 ? null : orderLines(o),
      h("div", { class: "order-card-foot" },
        h("span", { class: "muted" }, n === 0 ? paymentText(o) : `${t("items", n)} · ${paymentText(o)}`),
        h("strong", {}, money(o.total ?? 0)),
      ),
    ),
  );
}

function statusPill(o) {
  const key = o.confirming ? "confirming" : o.status;
  return h("span", { class: `pill pill-${key}` }, t("status")[key] ?? t("status").lost);
}

// ---- Helpers (as in ../order/app.js) ----

// h builds an element. Text is always set as text, never parsed as HTML.
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  setAttrs(el, attrs);
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

function setAttrs(el, attrs) {
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key === "value") el.value = value;
    else if (value === true) el.setAttribute(key, "");
    else if (value !== false && value != null) el.setAttribute(key, value);
  }
}

function cls(...names) {
  return names.filter(Boolean).join(" ");
}

function picture(name) {
  const src = API.replace(/order\/$/, "order/images/") + encodeURIComponent(name);
  return h("img", { src, alt: "", loading: "lazy", decoding: "async", onerror: (e) => e.currentTarget.remove() });
}

const iconPaths = {
  back: "M15 18l-6-6 6-6",
  chevron: "M9 18l6-6-6-6",
  close: "M18 6L6 18M6 6l12 12",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  check: "M20 6L9 17l-5-5",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2V3zM9 8h6M9 12h6M9 16h3",
  info: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 16v-4M12 8h.01",
  alert: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 8v4M12 16h.01",
  clock: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2",
  bag: "M5 8h14l-1 12H6L5 8zM9 8a3 3 0 016 0",
  card: "M3 6h18v12H3zM3 10h18M7 15h3",
  lock: "M6 11h12v9H6zM9 11V8a3 3 0 016 0v3",
  globe: "M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z",
};

function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  setAttrs(svg, {
    class: "icon", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2",
    "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
  });
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", iconPaths[name]);
  svg.append(path);
  return svg;
}

function money(cents) {
  return `$${((cents ?? 0) / 100).toFixed(2)}`;
}

function clock(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString(state.lang === "zh" ? "zh-CN" : "en", { hour: "numeric", minute: "2-digit" });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function newUUID() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function scopedStorage(prefix) {
  return {
    get(key) {
      try {
        return JSON.parse(localStorage.getItem(prefix + key) ?? "null") ?? undefined;
      } catch {
        return undefined;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(prefix + key, JSON.stringify(value));
      } catch {}
    },
    remove(key) {
      try {
        localStorage.removeItem(prefix + key);
      } catch {}
    },
  };
}

start();
