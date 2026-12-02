// Built by k8sdockside-plugin from src/ -- edit the TypeScript there, not this file.
"use strict";
(() => {
  // src/model/trident.ts
  var ORCHESTRATORS = "crd:tridentorchestrators.trident.netapp.io";
  var BACKEND_CONFIGS = "crd:tridentbackendconfigs.trident.netapp.io";
  var BACKENDS = "crd:tridentbackends.trident.netapp.io";
  var VOLUMES = "crd:tridentvolumes.trident.netapp.io";
  var PUBLICATIONS = "crd:tridentvolumepublications.trident.netapp.io";
  var NODES = "crd:tridentnodes.trident.netapp.io";
  var SNAPSHOTS = "crd:tridentsnapshots.trident.netapp.io";
  var VERSIONS = "crd:tridentversions.trident.netapp.io";
  var MIRRORS = "crd:tridentmirrorrelationships.trident.netapp.io";
  var PODS = "pods";
  var PVS = "persistentvolumes";
  var PVCS = "persistentvolumeclaims";
  var STORAGE_CLASSES = "storageclasses";
  var CSI_DRIVER = "csi.trident.netapp.io";
  function isTridentClass(sc) {
    return sc.provisioner === CSI_DRIVER || sc.provisioner === "netapp.io/trident";
  }
  function isTridentPV(pv) {
    return pv.spec?.csi?.driver === CSI_DRIVER;
  }

  // src/model/units.ts
  var BINARY = { Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4, Pi: 1024 ** 5, Ei: 1024 ** 6 };
  var DECIMAL = { k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18, m: 1e-3 };
  function quantity(value) {
    if (value === void 0 || value === null || value === "") return 0;
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    const match = /^\s*([0-9.]+(?:[eE][+-]?[0-9]+)?)\s*([A-Za-z]*)\s*$/.exec(value);
    if (!match) return 0;
    const n = Number(match[1]);
    if (!Number.isFinite(n)) return 0;
    const suffix = match[2] ?? "";
    if (suffix === "") return n;
    if (suffix in BINARY) return n * (BINARY[suffix] ?? 1);
    if (suffix in DECIMAL) return n * (DECIMAL[suffix] ?? 1);
    const loose = suffix.replace(/B$/i, "");
    if (`${loose}i` in BINARY) return n * (BINARY[`${loose}i`] ?? 1);
    return 0;
  }
  function size(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit++;
    }
    const digits = value >= 100 || unit === 0 ? 0 : value >= 10 ? 1 : 2;
    return `${value.toFixed(digits).replace(/\.0+$/, "")} ${units[unit]}`;
  }
  function percent(part, whole) {
    if (!(whole > 0)) return 0;
    return Math.max(0, Math.min(100, part / whole * 100));
  }
  function plural(n, word, many = `${word}s`) {
    return `${n} ${n === 1 ? word : many}`;
  }

  // src/model/inventory.ts
  function emptyLists() {
    return {
      orchestrators: [],
      configs: [],
      backends: [],
      volumes: [],
      publications: [],
      nodes: [],
      snapshots: [],
      versions: [],
      mirrors: [],
      pvs: [],
      claims: [],
      classes: [],
      controllerPods: [],
      nodePods: [],
      operatorPods: []
    };
  }
  var DRIVERS = {
    "ontap-nas": { label: "ONTAP NAS", family: "ONTAP", kind: "file", gives: "one FlexVol per volume, shared over NFS or SMB" },
    "ontap-nas-economy": { label: "ONTAP NAS economy", family: "ONTAP", kind: "file", gives: "one qtree per volume, many to a FlexVol" },
    "ontap-nas-flexgroup": { label: "ONTAP FlexGroup", family: "ONTAP", kind: "file", gives: "one FlexGroup per volume, spread over every aggregate" },
    "ontap-san": { label: "ONTAP SAN", family: "ONTAP", kind: "block", gives: "one LUN or namespace in its own FlexVol" },
    "ontap-san-economy": { label: "ONTAP SAN economy", family: "ONTAP", kind: "block", gives: "one LUN per volume, many to a FlexVol" },
    "solidfire-san": { label: "Element (SolidFire)", family: "Element", kind: "block", gives: "one Element volume per volume, over iSCSI" },
    "azure-netapp-files": { label: "Azure NetApp Files", family: "Cloud", kind: "file", gives: "one ANF volume per volume, over NFS or SMB" },
    "google-cloud-netapp-volumes": { label: "Google Cloud NetApp Volumes", family: "Cloud", kind: "file", gives: "one NetApp volume per volume in Google Cloud" },
    "gcp-cvs": { label: "Cloud Volumes Service", family: "Cloud", kind: "file", gives: "one CVS volume per volume in Google Cloud" }
  };
  function driverInfo(name) {
    const known = name ? DRIVERS[name] : void 0;
    if (known) return { name: name ?? "", ...known };
    return { name: name ?? "", label: name || "unknown driver", family: "Other", kind: "", gives: "" };
  }
  function wireProtocol(driver, spec, volumeProtocol = "") {
    const kind = volumeProtocol === "block" ? "block" : volumeProtocol === "file" ? "file" : driver.kind;
    if (kind === "block") {
      const san = String(spec.sanType ?? "").toLowerCase();
      if (san === "nvme") return "NVMe/TCP";
      if (san === "fcp") return "FC";
      return "iSCSI";
    }
    if (kind === "file") return String(spec.nasType ?? "").toLowerCase() === "smb" ? "SMB" : "NFS";
    return "—";
  }
  function persistedConfig(tbe) {
    const config = tbe?.config;
    if (!config || typeof config !== "object") return {};
    if (typeof config["storageDriverName"] === "string") return config;
    for (const value of Object.values(config)) {
      if (value && typeof value === "object" && typeof value.storageDriverName === "string") return value;
    }
    return {};
  }
  function podReady(pod) {
    if (pod.status?.phase !== "Running") return false;
    const statuses = pod.status.containerStatuses ?? [];
    return statuses.length > 0 && statuses.every((s) => s.ready === true);
  }
  function backendTone(tbc, tbe) {
    const suspended = (tbe?.userState ?? tbc?.spec?.userState ?? "").toLowerCase() === "suspended";
    if (tbe) {
      const state = (tbe.state ?? (tbe.online ? "online" : "unknown")).toLowerCase();
      const reason = tbe.stateReason ? ` ${tbe.stateReason}` : "";
      if (state === "online" && suspended) return { state: "suspended", tone: "info", sentence: "Online, but suspended: existing volumes work, new ones are not placed here.", suspended };
      if (state === "online") return { state, tone: "ok", sentence: "Online and taking new volumes.", suspended };
      if (state === "deleting") return { state, tone: "warn", sentence: "Being deleted: it goes once its last volume does.", suspended };
      if (state === "offline") return { state, tone: "error", sentence: `Offline: Trident cannot reach the storage.${reason}`, suspended };
      if (state === "failed") return { state, tone: "error", sentence: `Failed.${reason || " Trident could not initialise the driver."}`, suspended };
      return { state, tone: "warn", sentence: `Trident reports ${state}.${reason}`, suspended };
    }
    const phase = tbc?.status?.phase ?? "";
    const op = tbc?.status?.lastOperationStatus ?? "";
    const message = tbc?.status?.message ?? "";
    if (phase === "Lost") return { state: "lost", tone: "error", sentence: `Its backend was deleted out from under the config. ${message}`.trim(), suspended };
    if (op === "Failed") return { state: "failed", tone: "error", sentence: message || "Trident could not create a backend from this config.", suspended };
    if (op === "Processing" || phase === "") return { state: "pending", tone: "warn", sentence: message || "Trident has not picked this config up yet.", suspended };
    if (phase === "Deleting") return { state: "deleting", tone: "warn", sentence: message || "Being deleted.", suspended };
    return { state: phase.toLowerCase() || "unbound", tone: "warn", sentence: message || "No backend is bound to this config.", suspended };
  }
  function targetOf(spec, driver) {
    if (driver.family === "ONTAP") {
      const parts = [spec.svm ? `SVM ${spec.svm}` : "", spec.managementLIF ?? ""].filter(Boolean);
      return parts.join(" · ") || "ONTAP";
    }
    if (driver.family === "Element") return spec.Endpoint ? String(spec.Endpoint).replace(/^https?:\/\/[^@]*@/, "https://") : String(spec.SVIP ?? "");
    if (driver.family === "Cloud") return [spec.location, spec.serviceLevel].filter(Boolean).join(" · ");
    return "";
  }
  function volumeTone(volume, backendKnown) {
    const state = (volume.state ?? "online").toLowerCase();
    if (volume.orphaned || state === "missing_backend" || !backendKnown) return "error";
    if (state !== "online") return "warn";
    return "ok";
  }
  var ACCESS_SHORT = {
    ReadWriteOnce: "RWO",
    ReadOnlyMany: "ROX",
    ReadWriteMany: "RWX",
    ReadWriteOncePod: "RWOP"
  };
  function shortAccess(mode) {
    if (!mode) return "";
    return ACCESS_SHORT[mode] ?? mode;
  }
  function classBackends(sc, backends) {
    const params = sc.parameters ?? {};
    const named = /* @__PURE__ */ new Set();
    let namesPools = false;
    for (const key of ["storagePools", "additionalStoragePools"]) {
      const value = params[key];
      if (!value) continue;
      namesPools = true;
      for (const entry of value.split(";")) {
        const backend = entry.split(":")[0]?.trim();
        if (!backend) continue;
        let pattern = null;
        try {
          pattern = new RegExp(`^(?:${backend})$`);
        } catch {
          pattern = null;
        }
        for (const candidate of backends) if (pattern ? pattern.test(candidate.name) : candidate.name === backend) named.add(candidate.name);
      }
    }
    const type = params["backendType"] ?? "";
    let pool = namesPools ? backends.filter((b) => named.has(b.name)) : backends;
    if (type) pool = pool.filter((b) => b.driver.name === type);
    return pool.map((b) => b.name).sort();
  }
  var DEFAULT_CLASS = "storageclass.kubernetes.io/is-default-class";
  function inventory(lists) {
    const tbeByUUID = /* @__PURE__ */ new Map();
    const tbeByConfig = /* @__PURE__ */ new Map();
    for (const tbe of lists.backends) {
      if (tbe.backendUUID) tbeByUUID.set(tbe.backendUUID, tbe);
      if (tbe.configRef) tbeByConfig.set(tbe.configRef, tbe);
    }
    const used = /* @__PURE__ */ new Set();
    const pairs = [];
    for (const tbc of lists.configs) {
      const uuid = tbc.status?.backendInfo?.backendUUID ?? "";
      const tbe = uuid && tbeByUUID.get(uuid) || (tbc.metadata.uid ? tbeByConfig.get(tbc.metadata.uid) : void 0) || null;
      if (tbe) used.add(tbe);
      pairs.push({ tbc, tbe });
    }
    for (const tbe of lists.backends) if (!used.has(tbe)) pairs.push({ tbc: null, tbe });
    const backends = pairs.map(({ tbc, tbe }) => {
      const persisted = persistedConfig(tbe ?? void 0);
      const spec = { ...persisted, ...tbc?.spec ?? {} };
      const driver = driverInfo(spec.storageDriverName);
      const name = tbe?.backendName || tbc?.status?.backendInfo?.backendName || spec.backendName || tbc?.metadata.name || tbe?.metadata.name || "unnamed";
      const uuid = tbe?.backendUUID || tbc?.status?.backendInfo?.backendUUID || "";
      const status = backendTone(tbc, tbe);
      return {
        key: uuid || `tbc:${tbc?.metadata.namespace ?? ""}/${tbc?.metadata.name ?? name}`,
        name,
        uuid,
        tbc,
        tbe,
        spec,
        driver,
        protocol: wireProtocol(driver, spec),
        target: targetOf(spec, driver),
        svm: spec.svm ?? "",
        state: status.state,
        suspended: status.suspended,
        tone: status.tone,
        sentence: status.sentence,
        volumes: [],
        bytes: 0,
        snapshotBytes: 0,
        snapshots: 0,
        pools: [],
        limitVolumeSize: quantity(spec.limitVolumeSize),
        color: 0
      };
    });
    backends.sort((a, b) => a.name.localeCompare(b.name));
    let slot = 0;
    for (const b of backends) b.color = b.tbe ? Math.min(slot++, 6) : 7;
    const byUUID = new Map(backends.filter((b) => b.uuid).map((b) => [b.uuid, b]));
    const pvByName = /* @__PURE__ */ new Map();
    for (const pv of lists.pvs) if (isTridentPV(pv)) pvByName.set(pv.spec?.csi?.volumeHandle || pv.metadata.name, pv);
    const claimByKey = new Map(lists.claims.map((c) => [`${c.metadata.namespace}/${c.metadata.name}`, c]));
    const nodesOf = /* @__PURE__ */ new Map();
    for (const pub of lists.publications) {
      if (!pub.volumeID || !pub.nodeID) continue;
      const list = nodesOf.get(pub.volumeID) ?? [];
      if (!list.includes(pub.nodeID)) list.push(pub.nodeID);
      nodesOf.set(pub.volumeID, list);
    }
    const snapsOf = /* @__PURE__ */ new Map();
    let snapshotBytes = 0;
    for (const snap of lists.snapshots) {
      const volume = snap.spec?.volumeName ?? "";
      const bytes = quantity(snap.size_bytes);
      snapshotBytes += bytes;
      const entry = snapsOf.get(volume) ?? { count: 0, bytes: 0 };
      entry.count++;
      entry.bytes += bytes;
      snapsOf.set(volume, entry);
    }
    const mirrorOf = /* @__PURE__ */ new Map();
    for (const mirror of lists.mirrors) {
      for (const mapping of mirror.spec?.volumeMappings ?? []) {
        if (mapping.localPVCName) mirrorOf.set(`${mirror.metadata.namespace}/${mapping.localPVCName}`, mirror.spec?.state || "mirrored");
      }
    }
    const volumes = lists.volumes.map((tv) => {
      const name = tv.config?.name || tv.metadata.name;
      const backend = tv.backendUUID ? byUUID.get(tv.backendUUID) : void 0;
      const pv = pvByName.get(name);
      const ref = pv?.spec?.claimRef;
      const claim = ref?.namespace && ref.name ? { namespace: ref.namespace, name: ref.name } : null;
      const claimObject = claim ? claimByKey.get(`${claim.namespace}/${claim.name}`) : void 0;
      const snaps = snapsOf.get(name) ?? { count: 0, bytes: 0 };
      const view = {
        name,
        internalName: tv.config?.internalName ?? "",
        bytes: quantity(tv.config?.size) || quantity(pv?.spec?.capacity?.storage),
        protocol: backend ? wireProtocol(backend.driver, backend.spec, tv.config?.protocol) : tv.config?.protocol === "block" ? "block" : tv.config?.protocol === "file" ? "file" : "—",
        backendKey: backend?.key ?? "",
        backendName: backend?.name ?? "",
        pool: tv.pool ?? "",
        storageClass: tv.config?.storageClass || pv?.spec?.storageClassName || "",
        claim,
        claimPhase: claimObject?.status?.phase ?? "",
        pvName: pv?.metadata.name ?? "",
        accessMode: shortAccess(tv.config?.accessMode) || shortAccess(pv?.spec?.accessModes?.[0]),
        volumeMode: tv.config?.volumeMode || pv?.spec?.volumeMode || "Filesystem",
        state: tv.orphaned ? "orphaned" : tv.state ?? "online",
        tone: volumeTone(tv, Boolean(backend)),
        orphaned: Boolean(tv.orphaned),
        nodes: (nodesOf.get(name) ?? []).sort(),
        snapshots: snaps.count,
        snapshotBytes: snaps.bytes,
        created: claimObject?.metadata.creationTimestamp || pv?.metadata.creationTimestamp || tv.metadata.creationTimestamp || "",
        clonedFrom: tv.config?.cloneSourceVolume ?? "",
        imported: Boolean(tv.config?.importOriginalName),
        mirrored: claim ? mirrorOf.get(`${claim.namespace}/${claim.name}`) ?? "" : ""
      };
      if (backend) {
        backend.volumes.push(view);
        backend.bytes += view.bytes;
        backend.snapshots += view.snapshots;
        backend.snapshotBytes += view.snapshotBytes;
      }
      return view;
    });
    volumes.sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
    for (const backend of backends) {
      const pools = /* @__PURE__ */ new Map();
      for (const volume of backend.volumes) {
        const key = volume.pool || "default";
        const pool = pools.get(key) ?? { name: key, volumes: 0, bytes: 0 };
        pool.volumes++;
        pool.bytes += volume.bytes;
        pools.set(key, pool);
      }
      backend.pools = [...pools.values()].sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
    }
    const podOn = /* @__PURE__ */ new Map();
    for (const pod of lists.nodePods) if (pod.spec?.nodeName) podOn.set(pod.spec.nodeName, pod);
    const nodes = lists.nodes.filter((n) => !n.deleted).map((tn) => {
      const name = tn.name || tn.metadata.name;
      const mine = volumes.filter((v) => v.nodes.includes(name));
      const publication = tn.publicationState ?? "clean";
      const pod = podOn.get(name) ?? null;
      const ready = pod ? podReady(pod) : false;
      const tone = publication === "dirty" ? "warn" : pod && !ready ? "error" : publication === "cleanable" ? "info" : "ok";
      const os = tn.hostInfo?.os;
      return {
        name,
        iqn: tn.iqn ?? "",
        nqn: tn.nqn ?? "",
        wwpns: Object.values(tn.hostWWPNMap ?? {}).reduce((n, list) => n + list.length, 0),
        os: os ? [os.distro, os.version].filter(Boolean).join(" ") : "",
        services: tn.hostInfo?.services ?? [],
        ips: tn.ips ?? [],
        publicationState: publication,
        tone,
        volumes: mine,
        bytes: mine.reduce((n, v) => n + v.bytes, 0),
        pod,
        podReady: ready
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const pending = lists.claims.filter((c) => c.status?.phase === "Pending");
    const classes = lists.classes.filter(isTridentClass).map((sc) => {
      const mine = volumes.filter((v) => v.storageClass === sc.metadata.name);
      return {
        name: sc.metadata.name,
        sc,
        isDefault: sc.metadata.annotations?.[DEFAULT_CLASS] === "true",
        backendType: sc.parameters?.["backendType"] ?? "",
        backends: classBackends(sc, backends.filter((b) => b.tbe)),
        volumes: mine.length,
        bytes: mine.reduce((n, v) => n + v.bytes, 0),
        pending: pending.filter((c) => c.spec?.storageClassName === sc.metadata.name).length
      };
    }).sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
    const tridentClassNames = new Set(classes.map((c) => c.name));
    return {
      orchestrator: orchestratorView(lists),
      backends,
      volumes,
      nodes,
      classes,
      pendingClaims: pending.filter((c) => tridentClassNames.has(c.spec?.storageClassName ?? "")),
      totalBytes: volumes.reduce((n, v) => n + v.bytes, 0),
      snapshotCount: lists.snapshots.length,
      snapshotBytes,
      publications: lists.publications.length
    };
  }
  function orchestratorView(lists) {
    const torc = lists.orchestrators[0];
    const version = lists.versions[0];
    const anyPods = lists.controllerPods.length + lists.nodePods.length > 0;
    if (!torc && !version && !anyPods) return null;
    const status = torc?.status?.status ?? (anyPods ? "Running" : "Unknown");
    const controllerReady = lists.controllerPods.filter(podReady).length;
    const nodeReady = lists.nodePods.filter(podReady).length;
    let tone = "ok";
    if (/fail|error/i.test(status)) tone = "error";
    else if (/install(ing)?$|updat|uninstall/i.test(status) && status !== "Installed") tone = "warn";
    if (lists.controllerPods.length > 0 && controllerReady === 0) tone = "error";
    else if (tone === "ok" && nodeReady < lists.nodePods.length) tone = "warn";
    return {
      name: torc?.metadata.name ?? "trident",
      status,
      version: (torc?.status?.version || version?.trident_version || "").replace(/^v/, ""),
      namespace: torc?.status?.namespace || torc?.spec?.namespace || version?.metadata.namespace || lists.controllerPods[0]?.metadata.namespace || "",
      message: torc?.status?.message ?? "",
      tone,
      logLevel: torc?.spec?.logLevel || (torc?.spec?.debug ? "debug" : "info"),
      autosupport: torc ? !torc.spec?.silenceAutosupport : false,
      controllerReady,
      controllerTotal: lists.controllerPods.length,
      nodeReady,
      nodeTotal: lists.nodePods.length,
      operator: lists.operatorPods.length > 0 || Boolean(torc),
      operatorReady: lists.operatorPods.some(podReady)
    };
  }

  // node_modules/@k8sdockside/plugin-sdk/dom.js
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) {
      if (value === void 0 || value === false) continue;
      if (name === "class") node.className = String(value);
      else if (name === "text") node.textContent = String(value);
      else node.setAttribute(name, String(value));
    }
    append(node, children);
    return node;
  }
  function replace(parent, ...children) {
    parent.replaceChildren();
    append(parent, children);
  }
  function byId(id) {
    const node = document.getElementById(id);
    if (!node) throw new Error(`the page has no #${id}`);
    return node;
  }
  function svg(markup, className = "icon") {
    const holder = document.createElement("span");
    holder.innerHTML = markup;
    const node = holder.firstElementChild;
    if (!node) throw new Error("svg() was given no element");
    node.setAttribute("class", className);
    return node;
  }
  function append(parent, children) {
    for (const child of children) {
      if (child === null || child === void 0 || child === false) continue;
      parent.append(child);
    }
  }

  // src/ui/page.ts
  function fail(host, err) {
    const message = err instanceof Error ? err.message : String(err);
    replace(host, el("div", { class: "failure" }, el("strong", {}, "That did not work. "), el("span", {}, message)));
  }
  function start(hostId, body) {
    const run = async () => {
      const host = document.getElementById(hostId);
      try {
        const ctx = await k8sdockside.ready();
        await body(ctx);
      } catch (err) {
        if (host) fail(host, err);
      }
    };
    void run();
  }
  async function maybeList(query) {
    try {
      return await k8sdockside.list(query);
    } catch {
      return [];
    }
  }
  var CONTROLLER_SELECTOR = "app=controller.csi.trident.netapp.io";
  var NODE_SELECTOR = "app=node.csi.trident.netapp.io";
  var OPERATOR_SELECTOR = "app=operator.trident.netapp.io";
  async function loadLists(want) {
    const lists = emptyLists();
    const all = !want;
    const has = (key) => all || want.includes(key);
    const jobs = [];
    const add = (key, query) => {
      if (!has(key)) return;
      jobs.push(
        maybeList(query).then((items) => {
          lists[key] = items;
        })
      );
    };
    add("orchestrators", { kind: ORCHESTRATORS });
    add("configs", { kind: BACKEND_CONFIGS });
    add("backends", { kind: BACKENDS });
    add("volumes", { kind: VOLUMES });
    add("publications", { kind: PUBLICATIONS });
    add("nodes", { kind: NODES });
    add("snapshots", { kind: SNAPSHOTS });
    add("versions", { kind: VERSIONS });
    add("mirrors", { kind: MIRRORS });
    add("pvs", { kind: PVS });
    add("claims", { kind: PVCS });
    add("classes", { kind: STORAGE_CLASSES });
    add("controllerPods", { kind: PODS, selector: CONTROLLER_SELECTOR });
    add("nodePods", { kind: PODS, selector: NODE_SELECTOR });
    add("operatorPods", { kind: PODS, selector: OPERATOR_SELECTOR });
    await Promise.all(jobs);
    return lists;
  }
  function remember(key, value) {
    try {
      void k8sdockside.storage?.set(key, value);
    } catch {
    }
  }

  // src/ui/icons.ts
  var wrap = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  var ICONS = {
    backend: wrap('<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6"/>'),
    volume: wrap('<ellipse cx="12" cy="5.5" rx="7.5" ry="2.5"/><path d="M4.5 5.5v13c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-13"/><path d="M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5"/>'),
    capacity: wrap('<path d="M3 20h18"/><path d="M6 20V11M10 20V6M14 20v-8M18 20V9"/>'),
    snapshot: wrap('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
    node: wrap('<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>'),
    link: wrap('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
    layers: wrap('<path d="M12 3 2 8l10 5 10-5z"/><path d="m2 13 10 5 10-5"/>'),
    alert: wrap('<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>'),
    check: wrap('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'),
    info: wrap('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
    clock: wrap('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    flow: wrap('<path d="M3 6h4c5 0 5 12 10 12h4"/><path d="M3 18h4c2.5 0 3.5-3 4.5-6"/><path d="M14 8c.9-1.3 1.9-2 3-2h4"/>'),
    grid: wrap('<rect x="3" y="3" width="10" height="10" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="15" y="11" width="6" height="10" rx="1"/><rect x="3" y="15" width="10" height="6" rx="1"/>'),
    chart: wrap('<path d="M3 3v18h18"/><path d="m7 15 4-5 3 3 5-6"/>'),
    shield: wrap('<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>'),
    cloud: wrap('<path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4 4 0 0 1-.5 8.5z"/>'),
    pause: wrap('<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>'),
    gauge: wrap('<path d="M4 17a8 8 0 1 1 16 0"/><path d="m12 17 4-5"/>'),
    search: wrap('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'),
    plug: wrap('<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/>'),
    mirror: wrap('<path d="M4 12a8 8 0 0 1 13.7-5.6L20 9"/><path d="M20 4v5h-5"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15"/><path d="M4 20v-5h5"/>'),
    trident: wrap('<path d="M12 21V6"/><path d="M6 3v5a6 6 0 0 0 12 0V3"/><path d="m12 3-1.6 3h3.2z"/>')
  };

  // src/ui/parts.ts
  function icon(name, className = "ico") {
    return svg(ICONS[name], className);
  }
  function pill(text, tone = "", title = "") {
    return el("span", { class: `pill t-${tone || "none"}`, ...title ? { title } : {} }, text);
  }
  function nothing(message, iconName = "info") {
    return el("div", { class: "empty" }, icon(iconName), el("span", {}, message));
  }
  function meter(value, tone = "info", label = "") {
    const bar = el("div", { class: "meter", role: "progressbar", "aria-valuenow": Math.round(value), "aria-valuemin": 0, "aria-valuemax": 100, ...label ? { "aria-label": label } : {} });
    const fill = el("span", { class: `meter-fill t-${tone || "none"}` });
    fill.style.width = `${Math.max(0, Math.min(100, value))}%`;
    bar.append(fill);
    return bar;
  }

  // src/ui/widgets.ts
  function familyIcon(b) {
    return b.driver.family === "Cloud" ? "cloud" : b.driver.kind === "block" ? "volume" : "backend";
  }
  function badge(b) {
    return el("span", { class: `badge c-${b.color}`, "aria-hidden": "true" }, icon(familyIcon(b)));
  }
  function backendRef(b) {
    if (b.tbc) return { kind: BACKEND_CONFIGS, namespace: b.tbc.metadata.namespace ?? "", name: b.tbc.metadata.name };
    if (b.tbe) return { kind: BACKENDS, namespace: b.tbe.metadata.namespace ?? "", name: b.tbe.metadata.name };
    return null;
  }

  // src/ui/backend-card.ts
  function backendCard(b, ctx) {
    const ref = backendRef(b);
    const name = el("div", { class: "backend-name" }, b.name);
    const head = el(
      "div",
      { class: "backend-head" },
      badge(b),
      el("div", { style: "min-width:0" }, name, el("div", { class: "backend-driver" }, `${b.driver.label} · ${b.protocol}`)),
      el("div", { class: "backend-state" }, pill(b.state, b.tone), b.tbe && b.tbc?.status?.lastOperationStatus && b.tbc.status.lastOperationStatus !== "Success" ? pill(`last change ${b.tbc.status.lastOperationStatus.toLowerCase()}`, b.tbc.status.lastOperationStatus === "Failed" ? "error" : "warn") : null)
    );
    const bad = b.tone === "error" || b.tone === "warn";
    const sentence = el("p", { class: `backend-sentence${bad ? " bad" : ""}` }, b.sentence);
    const target = b.target ? el("div", { class: "target" }, icon("link"), el("span", { class: "mono" }, b.target)) : null;
    const kv = el(
      "div",
      { class: "kv" },
      el("div", {}, el("div", { class: "kv-value" }, String(b.volumes.length)), el("div", { class: "kv-label" }, "volumes")),
      el("div", {}, el("div", { class: "kv-value" }, size(b.bytes)), el("div", { class: "kv-label" }, "provisioned")),
      el("div", {}, el("div", { class: "kv-value" }, String(b.snapshots)), el("div", { class: "kv-label" }, b.snapshotBytes ? `snapshots · ${size(b.snapshotBytes)}` : "snapshots"))
    );
    const pools = b.pools.length ? el(
      "ul",
      { class: "pools" },
      ...b.pools.slice(0, 6).map(
        (p) => el(
          "li",
          { title: `${p.name}: ${plural(p.volumes, "volume")}, ${size(p.bytes)}` },
          el("span", { class: "mono", style: "overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }, p.name),
          meter(percent(p.bytes, b.bytes), "info", p.name),
          el("span", { class: "faint" }, `${size(p.bytes)} · ${p.volumes}`)
        )
      )
    ) : null;
    const facts = [];
    if (b.limitVolumeSize) facts.push(`volumes up to ${size(b.limitVolumeSize)}`);
    if (b.spec.limitAggregateUsage) facts.push(`aggregates kept under ${b.spec.limitAggregateUsage}`);
    if (b.spec.storagePrefix) facts.push(`prefix “${b.spec.storagePrefix}”`);
    if (b.spec.autoExportPolicy) facts.push("automatic export policies");
    if ((b.spec.storage?.length ?? 0) > 0) facts.push(plural(b.spec.storage?.length ?? 0, "virtual pool"));
    const foot = el("div", { class: "backend-foot" });
    if (b.tbc) foot.append(pill(`config ${b.tbc.metadata.namespace}/${b.tbc.metadata.name}`, "", "The TridentBackendConfig behind it"));
    else if (b.tbe) foot.append(pill("made with tridentctl", "", "No TridentBackendConfig: it is managed with tridentctl"));
    if (b.tbc?.status?.deletionPolicy || b.tbc?.spec?.deletionPolicy) foot.append(pill(`on delete: ${b.tbc.status?.deletionPolicy || b.tbc.spec?.deletionPolicy}`, ""));
    if (b.spec.credentials?.name) foot.append(pill(`secret ${b.spec.credentials.name}`, "", "The credentials are a Secret; the plugin never reads it"));
    const buttons = el("div", { class: "backend-buttons" });
    const volumesBtn = el("button", { type: "button", class: "btn" }, "Volumes");
    volumesBtn.addEventListener("click", () => {
      remember("volumes-backend", b.key);
      void k8sdockside.openView("volumes");
    });
    buttons.append(volumesBtn);
    if (b.tbc && ctx.write) {
      const tbcRef = { kind: BACKEND_CONFIGS, namespace: b.tbc.metadata.namespace ?? "", name: b.tbc.metadata.name };
      const suspend = el("button", { type: "button", class: "btn" }, b.suspended ? "Resume" : "Suspend");
      suspend.title = b.suspended ? "Let Trident place new volumes here again" : "Stop Trident placing new volumes here; existing ones keep working";
      suspend.addEventListener("click", () => void k8sdockside.run(b.suspended ? "resume-backend" : "suspend-backend", tbcRef).catch(() => void 0));
      buttons.append(suspend);
    }
    if (ref) {
      const openBtn = el("button", { type: "button", class: "btn" }, "Open");
      openBtn.addEventListener("click", () => void k8sdockside.open(ref));
      buttons.append(openBtn);
    }
    foot.append(buttons);
    return el(
      "article",
      { class: `backend c-${b.color}` },
      head,
      sentence,
      target,
      kv,
      pools,
      facts.length ? el("div", { class: "faint", style: "font-size:12px" }, facts.join(" · ")) : null,
      b.driver.gives ? el("div", { class: "faint", style: "font-size:12px" }, `Each volume is ${b.driver.gives}.`) : null,
      foot
    );
  }

  // src/pages/tbc.ts
  start("panel", async (ctx) => {
    const host = byId("panel");
    const tbc = await k8sdockside.object();
    const lists = await loadLists(["backends", "volumes", "snapshots", "pvs", "publications"]);
    lists.configs = [tbc];
    const inv = inventory(lists);
    const view = inv.backends.find((b) => b.tbc?.metadata.uid === tbc.metadata.uid && b.tbc?.metadata.name === tbc.metadata.name);
    if (!view) {
      replace(host, nothing("Trident has not read this config yet."));
      return;
    }
    const node = backendCard(view, ctx);
    node.style.boxShadow = "none";
    replace(host, node);
  });
})();
