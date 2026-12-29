export class FakeNode {
  nodeType: number;
  nodeName: string;
  ownerDocument: FakeDocument | null;
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  private captureListeners = new Map<string, Set<(evt: Event) => void>>();
  private bubbleListeners = new Map<string, Set<(evt: Event) => void>>();

  private getListenerBucket(capture?: boolean | AddEventListenerOptions) {
    const isCapture =
      typeof capture === "boolean" ? capture : Boolean(capture?.capture);
    return isCapture ? this.captureListeners : this.bubbleListeners;
  }

  constructor(nodeType: number, nodeName: string, doc: FakeDocument | null) {
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this.ownerDocument = doc;
  }

  get parentElement(): FakeElement | null {
    return this.parentNode && this.parentNode.nodeType === 1
      ? (this.parentNode as FakeElement)
      : null;
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }

  get lastChild(): FakeNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get nextSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
  }

  get previousSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx > 0 ? (this.parentNode.childNodes[idx - 1] ?? null) : null;
  }

  get isConnected(): boolean {
    if (this === this.ownerDocument) return true;
    let cur: FakeNode | null = this.parentNode;
    while (cur) {
      if (cur === this.ownerDocument) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  contains(other: FakeNode | null): boolean {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  appendChild<T extends FakeNode>(node: T): T {
    if (node.nodeType === 11) {
      const items = [...node.childNodes];
      for (const item of items) this.appendChild(item);
      return node;
    }
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }

  insertBefore<T extends FakeNode>(node: T, refNode: FakeNode | null): T {
    if (!refNode) return this.appendChild(node);
    if (node.nodeType === 11) {
      const items = [...node.childNodes];
      for (const item of items) this.insertBefore(item, refNode);
      return node;
    }
    if (node.parentNode) node.parentNode.removeChild(node);
    const idx = this.childNodes.indexOf(refNode);
    if (idx === -1) return this.appendChild(node);
    node.parentNode = this;
    this.childNodes.splice(idx, 0, node);
    return node;
  }

  removeChild<T extends FakeNode>(node: T): T {
    const idx = this.childNodes.indexOf(node);
    if (idx !== -1) {
      this.childNodes.splice(idx, 1);
      node.parentNode = null;
    }
    return node;
  }

  addEventListener(
    type: string,
    fn: ((evt: Event) => void) | null,
    options?: boolean | AddEventListenerOptions,
  ) {
    if (!fn) return;
    const bucket = this.getListenerBucket(options);
    let set = bucket.get(type);
    if (!set) {
      set = new Set();
      bucket.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(
    type: string,
    fn: ((evt: Event) => void) | null,
    options?: boolean | EventListenerOptions,
  ) {
    if (!fn) return;
    this.getListenerBucket(options).get(type)?.delete(fn);
  }

  dispatchEvent(evt: Event): boolean {
    const targetChain: FakeNode[] = [this];
    let cur: FakeNode | null = this.parentNode;
    while (cur) {
      targetChain.push(cur);
      cur = cur.parentNode;
    }
    if (
      this.ownerDocument &&
      targetChain[targetChain.length - 1] !== this.ownerDocument
    ) {
      targetChain.push(this.ownerDocument);
    }
    Object.defineProperty(evt, "target", { configurable: true, value: this });
    let stopped = false;
    const origStop = evt.stopPropagation?.bind(evt);
    Object.defineProperty(evt, "stopPropagation", {
      configurable: true,
      value: () => {
        stopped = true;
        origStop?.();
      },
    });
    for (let i = targetChain.length - 1; i >= 0; i -= 1) {
      const node = targetChain[i];
      Object.defineProperty(evt, "currentTarget", {
        configurable: true,
        value: node,
      });
      for (const h of Array.from(node.captureListeners.get(evt.type) ?? [])) {
        h(evt);
      }
      if (stopped) return !evt.defaultPrevented;
    }
    for (const node of targetChain) {
      Object.defineProperty(evt, "currentTarget", {
        configurable: true,
        value: node,
      });
      for (const h of Array.from(node.bubbleListeners.get(evt.type) ?? [])) {
        h(evt);
      }
      if (stopped || !evt.bubbles) break;
    }
    return !evt.defaultPrevented;
  }

  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join("");
  }

  set textContent(val: string) {
    for (const c of [...this.childNodes]) this.removeChild(c);
    if (val) {
      this.appendChild(new FakeText(val, this.ownerDocument));
    }
  }
}

export class FakeText extends FakeNode {
  data: string;
  constructor(data: string, doc: FakeDocument | null) {
    super(3, "#text", doc);
    this.data = data;
  }
  get nodeValue(): string {
    return this.data;
  }
  set nodeValue(val: string) {
    this.data = String(val ?? "");
  }
  get textContent(): string {
    return this.data;
  }
  set textContent(val: string) {
    this.data = String(val ?? "");
  }
}

export class FakeComment extends FakeNode {
  data: string;
  constructor(data: string, doc: FakeDocument | null) {
    super(8, "#comment", doc);
    this.data = data;
  }
  get textContent(): string {
    return "";
  }
}

export class FakeFragment extends FakeNode {
  constructor(doc: FakeDocument | null) {
    super(11, "#document-fragment", doc);
  }
}

export class FakeElement extends FakeNode {
  tagName: string;
  namespaceURI: string;
  oninput: ((evt: Event) => void) | null = null;
  onchange: ((evt: Event) => void) | null = null;
  private attrs = new Map<string, string>();
  private _value = "";
  private _checked = false;
  inert = false;
  dataset: Record<string, string> = {};
  classList = {
    add: (...tokens: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const tok of tokens) set.add(tok);
      this.className = Array.from(set).join(" ");
    },
    remove: (...tokens: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const tok of tokens) set.delete(tok);
      this.className = Array.from(set).join(" ");
    },
    toggle: (token: string, force?: boolean) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      const next = force !== undefined ? force : !set.has(token);
      if (next) set.add(token);
      else set.delete(token);
      this.className = Array.from(set).join(" ");
      return next;
    },
    contains: (token: string) =>
      this.className.split(/\s+/).filter(Boolean).includes(token),
  };
  style: Record<string, unknown> & {
    setProperty: (k: string, v: string) => void;
    removeProperty: (k: string) => void;
  };

  constructor(
    tagName: string,
    doc: FakeDocument | null,
    namespaceURI = "http://www.w3.org/1999/xhtml",
  ) {
    super(1, tagName.toUpperCase(), doc);
    this.tagName = tagName.toUpperCase();
    this.namespaceURI = namespaceURI;
    const styleStore: Record<string, unknown> = {
      setProperty: (k: string, v: string) => {
        styleStore[k] = v;
      },
      removeProperty: (k: string) => {
        delete styleStore[k];
      },
    };
    this.style = styleStore as FakeElement["style"];
  }

  get children(): FakeElement[] {
    return this.childNodes.filter((n): n is FakeElement => n.nodeType === 1);
  }

  get value(): string {
    return this._value;
  }
  set value(v: string) {
    this._value = String(v ?? "");
  }

  get checked(): boolean {
    return this._checked;
  }
  set checked(v: boolean) {
    this._checked = Boolean(v);
  }

  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }
  set disabled(v: boolean) {
    if (v) this.setAttribute("disabled", "");
    else this.removeAttribute("disabled");
  }

  get hidden(): boolean {
    return this.hasAttribute("hidden");
  }
  set hidden(v: boolean) {
    if (v) this.setAttribute("hidden", "");
    else this.removeAttribute("hidden");
  }

  get type(): string {
    return (
      this.getAttribute("type") ??
      (this.tagName === "BUTTON" ? "submit" : "text")
    );
  }
  set type(v: string) {
    this.setAttribute("type", String(v));
  }

  get className(): string {
    return this.getAttribute("class") ?? "";
  }
  set className(v: string) {
    this.setAttribute("class", String(v));
  }

  get id(): string {
    return this.getAttribute("id") ?? "";
  }
  set id(v: string) {
    this.setAttribute("id", String(v));
  }

  get tabIndex(): number {
    const raw = this.getAttribute("tabindex");
    if (raw !== null) {
      const n = Number(raw);
      return Number.isNaN(n) ? 0 : n;
    }
    if (
      this.tagName === "BUTTON" ||
      this.tagName === "INPUT" ||
      this.tagName === "SELECT" ||
      this.tagName === "TEXTAREA"
    ) {
      return 0;
    }
    return -1;
  }
  set tabIndex(v: number) {
    this.setAttribute("tabindex", String(v));
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name.toLowerCase()) ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name.toLowerCase(), String(value));
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name.toLowerCase());
  }
  hasAttribute(name: string): boolean {
    return this.attrs.has(name.toLowerCase());
  }

  focus(): void {
    if (this.ownerDocument) {
      this.ownerDocument.activeElement = this;
    }
  }

  closest(selector: string): FakeElement | null {
    const parts = selector
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.some((p) => this.matchesSingle(p))) return this;
    let cur: FakeElement | null = this.parentElement;
    while (cur) {
      if (parts.some((p) => cur.matchesSingle(p))) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  matchesSingle(selector: string): boolean {
    if (selector === "[hidden]") return this.hasAttribute("hidden");
    if (selector === "[inert]")
      return this.hasAttribute("inert") || this.inert;
    if (selector === "button:not([disabled])")
      return this.tagName === "BUTTON" && !this.disabled;
    if (selector === "input:not([disabled]):not([type='hidden'])") {
      return (
        this.tagName === "INPUT" && !this.disabled && this.type !== "hidden"
      );
    }
    const tagAttrMatch =
      /^([a-zA-Z0-9_-]+)\[([^\]=]+)=(?:'([^']*)'|"([^"]*)")\]$/.exec(
        selector,
      );
    if (tagAttrMatch) {
      const [, tag, attr, sqVal, dqVal] = tagAttrMatch;
      const expected = sqVal ?? dqVal ?? "";
      return (
        this.tagName === tag.toUpperCase() &&
        this.getAttribute(attr) === expected
      );
    }
    if (selector.startsWith("[") && selector.endsWith("]")) {
      const inner = selector.slice(1, -1);
      const eq = inner.indexOf("=");
      if (eq === -1) return this.hasAttribute(inner);
      const attr = inner.slice(0, eq).trim();
      const expected = inner
        .slice(eq + 1)
        .trim()
        .replace(/^['"]|['"]$/g, "");
      return this.getAttribute(attr) === expected;
    }
    return this.tagName === selector.toUpperCase();
  }

  querySelectorAll(selector: string): FakeElement[] {
    const parts = selector
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const out: FakeElement[] = [];
    const walk = (node: FakeElement) => {
      for (const child of node.children) {
        if (parts.some((p) => child.matchesSingle(p))) {
          out.push(child);
        }
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  click(): void {
    const evt = new Event("click", { bubbles: true, cancelable: true });
    this.dispatchEvent(evt);
    if (
      !evt.defaultPrevented &&
      this.tagName === "BUTTON" &&
      this.type === "submit"
    ) {
      const form = this.closest("form");
      if (form) {
        form.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
      }
    }
  }
}

export class FakeHTMLIFrameElement extends FakeElement {}

export class FakeDocument extends FakeNode {
  documentElement: FakeElement;
  head: FakeElement;
  body: FakeElement;
  activeElement: FakeElement | null = null;
  defaultView: unknown = null;
  oninput: ((evt: Event) => void) | null = null;

  constructor() {
    super(9, "#document", null);
    this.ownerDocument = this;
    this.documentElement = new FakeElement("html", this);
    this.head = new FakeElement("head", this);
    this.body = new FakeElement("body", this);
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }
  createElementNS(ns: string, tag: string): FakeElement {
    return new FakeElement(tag, this, ns);
  }
  createTextNode(text: string): FakeText {
    return new FakeText(String(text ?? ""), this);
  }
  createComment(text: string): FakeComment {
    return new FakeComment(String(text ?? ""), this);
  }
  createDocumentFragment(): FakeFragment {
    return new FakeFragment(this);
  }
  querySelectorAll(selector: string): FakeElement[] {
    return this.documentElement.querySelectorAll(selector);
  }
  querySelector(selector: string): FakeElement | null {
    return this.documentElement.querySelector(selector);
  }
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

export function installDomEnv() {
  const doc = new FakeDocument();
  const winListeners = new Map<string, Set<(evt: Event) => void>>();
  const fakeWindow = {
    document: doc,
    HTMLElement: FakeElement,
    HTMLInputElement: FakeElement,
    HTMLSelectElement: FakeElement,
    HTMLTextAreaElement: FakeElement,
    HTMLIFrameElement: FakeHTMLIFrameElement,
    Element: FakeElement,
    Node: FakeNode,
    location: { href: "http://localhost:3000/" },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    getComputedStyle: () => ({ display: "block", visibility: "visible" }),
    matchMedia: () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
    addEventListener(type: string, fn: (evt: Event) => void) {
      let set = winListeners.get(type);
      if (!set) {
        set = new Set();
        winListeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: (evt: Event) => void) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt: Event) {
      const list = Array.from(winListeners.get(evt.type) ?? []);
      for (const h of list) h(evt);
      return true;
    },
  };
  doc.defaultView = fakeWindow;

  Object.defineProperty(globalThis, "window", {
    value: fakeWindow,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "document", {
    value: doc,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "HTMLElement", {
    value: FakeElement,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "HTMLInputElement", {
    value: FakeElement,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "HTMLIFrameElement", {
    value: FakeHTMLIFrameElement,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "Element", {
    value: FakeElement,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "Node", {
    value: FakeNode,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "localStorage", {
    value: createMemoryStorage(),
    configurable: true,
    writable: true,
  });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
    true;

  return { doc, fakeWindow };
}

// Install once at import time so React 19 initializes canUseDOM & isInputEventSupported = true.
installDomEnv();
