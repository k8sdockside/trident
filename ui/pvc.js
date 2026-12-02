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
  function openName(label, ref, className = "link-name") {
    if (!ref) return el("span", { class: className }, label);
    const node = el("button", { type: "button", class: className, title: `Open ${label}` }, label);
    node.addEventListener("click", (e) => {
      e.stopPropagation();
      void k8sdockside.open(ref);
    });
    return node;
  }
  function facts(pairs) {
    const list = el("dl", { class: "facts" });
    for (const [term, value] of pairs) list.append(el("dt", {}, term), el("dd", {}, typeof value === "string" ? value || "—" : value));
    return list;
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

  // src/model/protect.ts
  var PROTECT_GROUP = "protect.trident.netapp.io";
  var PROTECT_API = `${PROTECT_GROUP}/v1`;
  var P_APPS = `crd:applications.${PROTECT_GROUP}`;
  var P_VAULTS = `crd:appvaults.${PROTECT_GROUP}`;
  var P_SNAPSHOTS = `crd:snapshots.${PROTECT_GROUP}`;
  var P_BACKUPS = `crd:backups.${PROTECT_GROUP}`;
  var P_SCHEDULES = `crd:schedules.${PROTECT_GROUP}`;
  var P_SNAPSHOT_RESTORES = `crd:snapshotrestores.${PROTECT_GROUP}`;
  var P_BACKUP_RESTORES = `crd:backuprestores.${PROTECT_GROUP}`;
  var P_SNAPSHOT_INPLACE = `crd:snapshotinplacerestores.${PROTECT_GROUP}`;
  var P_BACKUP_INPLACE = `crd:backupinplacerestores.${PROTECT_GROUP}`;
  var P_MIRRORS = `crd:appmirrorrelationships.${PROTECT_GROUP}`;
  var P_HOOKS = `crd:exechooks.${PROTECT_GROUP}`;
  var SNAPSHOT_CLASSES = "crd:volumesnapshotclasses.snapshot.storage.k8s.io";
  var PROTECT_SELECTOR = "app.kubernetes.io/name=trident-protect";
  function emptyProtect() {
    return { served: false, apps: [], vaults: [], snapshots: [], backups: [], schedules: [], restores: [], mirrors: [], snapshotClasses: [], controllerPods: [] };
  }
  var DONE = /^(completed|available|ready|succeeded)$/i;
  var FAILED = /^(failed|error)$/i;
  var RUNNING = /^(running|pending|inprogress|in progress|removing|creating)$/i;
  function stateTone(state) {
    const s = state ?? "";
    if (DONE.test(s)) return "ok";
    if (FAILED.test(s)) return "error";
    if (RUNNING.test(s)) return "info";
    return s ? "warn" : "";
  }
  function time(ts) {
    const t = ts ? Date.parse(ts) : NaN;
    return Number.isNaN(t) ? 0 : t;
  }
  function point(kind, o) {
    const st = o.status ?? {};
    const state = st.state ?? "";
    const done = DONE.test(state);
    let progress = -1;
    if (kind === "Backup" && !done) {
      let total = 0;
      let moved = 0;
      for (const v of st.progress?.volumeBackups ?? []) {
        const p = v.progress ?? {};
        const t = p.totalBytes ?? (p.bytesCompleted ?? 0) + (p.bytesRemaining ?? 0);
        total += t;
        moved += p.bytesCompleted ?? 0;
      }
      if (total > 0) progress = moved / total;
    }
    const bytes = st.restoreSize ?? (st.volumeInfos ?? []).reduce((n, v) => n + (v.capacity?.used ?? v.capacity?.allocated ?? 0), 0);
    return {
      kind,
      name: o.metadata.name,
      namespace: o.metadata.namespace ?? "",
      app: o.spec?.applicationRef ?? "",
      vault: st.appVaultRef ?? o.spec?.appVaultRef ?? "",
      archivePath: st.appArchivePath ?? "",
      state: state || "Pending",
      tone: stateTone(state || "Pending"),
      at: time(st.completionTimestamp) || time(o.metadata.creationTimestamp),
      done,
      error: st.error ?? "",
      bytes,
      progress,
      scheduled: o.metadata.labels?.["protect.trident.netapp.io/schedule"] ?? o.metadata.annotations?.["protect.trident.netapp.io/schedule"] ?? "",
      object: o
    };
  }
  var DAY = 864e5;
  var WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  function pad(n) {
    return String(n ?? "0").padStart(2, "0");
  }
  function describeSchedule(spec = {}) {
    const at = `${pad(spec.hour)}:${pad(spec.minute)}`;
    switch ((spec.granularity ?? "").toLowerCase()) {
      case "hourly":
        return { when: `Hourly at :${pad(spec.minute)}`, periodMs: DAY / 24 };
      case "daily":
        return { when: `Daily at ${at}`, periodMs: DAY };
      case "weekly":
        return { when: `${WEEKDAYS[Number(spec.dayOfWeek ?? 0)] ?? "Weekly"}s at ${at}`, periodMs: 7 * DAY };
      case "monthly":
        return { when: `Monthly on day ${spec.dayOfMonth === "-1" ? "last" : spec.dayOfMonth ?? "1"} at ${at}`, periodMs: 31 * DAY };
      default: {
        const rule = spec.recurrenceRule ?? "";
        const freq = /FREQ=(\w+)/.exec(rule)?.[1] ?? "";
        const interval = Number(/INTERVAL=(\d+)/.exec(rule)?.[1] ?? 1);
        const unit = { MINUTELY: 6e4, HOURLY: DAY / 24, DAILY: DAY, WEEKLY: 7 * DAY }[freq] ?? DAY;
        const words = { MINUTELY: "minute", HOURLY: "hour", DAILY: "day", WEEKLY: "week" }[freq] ?? "run";
        return { when: rule ? `Every ${interval > 1 ? `${interval} ${words}s` : words}` : "Custom", periodMs: unit * interval };
      }
    }
  }
  function schedule(o) {
    const spec = o.spec ?? {};
    const { when, periodMs } = describeSchedule(spec);
    return {
      name: o.metadata.name,
      namespace: o.metadata.namespace ?? "",
      app: spec.applicationRef ?? "",
      vault: spec.appVaultRef ?? "",
      // Protect treats a schedule with no `enabled` as enabled.
      enabled: spec.enabled !== false,
      granularity: spec.granularity ?? "",
      when,
      keepSnapshots: Number(spec.snapshotRetention ?? 0),
      keepBackups: Number(spec.backupRetention ?? 0),
      periodMs,
      state: o.status?.state ?? "",
      error: o.status?.error ?? "",
      last: time(o.status?.lastScheduleTime),
      object: o
    };
  }
  function vault(o, points) {
    const spec = o.spec ?? {};
    const cfg = spec.providerConfig ?? {};
    const bucket = cfg.s3?.bucketName ?? cfg.azure?.bucketName ?? cfg.gcp?.bucketName ?? "";
    const endpoint = cfg.s3?.endpoint ?? cfg.azure?.endpoint ?? (cfg.gcp?.projectID ? `project ${cfg.gcp.projectID}` : "");
    const secrets = /* @__PURE__ */ new Set();
    for (const ref of Object.values(spec.providerCredentials ?? {})) if (ref?.valueFromSecret?.name) secrets.add(ref.valueFromSecret.name);
    const state = o.status?.state ?? "";
    return {
      name: o.metadata.name,
      namespace: o.metadata.namespace ?? "",
      provider: spec.providerType ?? "",
      bucket,
      endpoint,
      state: state || "Pending",
      tone: o.status?.error ? "error" : stateTone(state || "Pending"),
      error: o.status?.error ?? "",
      secrets: [...secrets],
      points: points.filter((p) => p.vault === o.metadata.name).length,
      object: o
    };
  }
  function restore(kind, o) {
    const st = o.status ?? {};
    const inPlace = kind.includes("Inplace");
    const source = st.sourceSnapshot ?? st.sourceBackup;
    const map = o.spec?.namespaceMapping ?? [];
    return {
      kind,
      name: o.metadata.name,
      namespace: o.metadata.namespace ?? "",
      inPlace,
      from: source?.name ? `${source.namespace ? `${source.namespace}/` : ""}${source.name}` : (o.spec?.appArchivePath ?? "").split("/").slice(-1)[0] ?? "",
      to: inPlace ? o.metadata.namespace ?? "" : map.map((m) => m.destination).join(", ") || (o.metadata.namespace ?? ""),
      state: st.state || "Pending",
      tone: stateTone(st.state || "Pending"),
      error: st.error ?? "",
      at: time(st.completionTimestamp) || time(o.metadata.creationTimestamp),
      object: o
    };
  }
  function age(ms) {
    if (!Number.isFinite(ms)) return "never";
    const h = ms / 36e5;
    if (h < 1) return `${Math.max(1, Math.round(ms / 6e4))} minutes`;
    if (h < 48) return `${Math.round(h)} hours`;
    return `${Math.round(h / 24)} days`;
  }
  function protectView(lists, workloads, now = Date.now()) {
    const points = [...lists.snapshots.map((o) => point("Snapshot", o)), ...lists.backups.map((o) => point("Backup", o))].sort((a, b) => b.at - a.at);
    const schedules = lists.schedules.map(schedule);
    const byNs = new Map(workloads.map((w) => [w.namespace, w]));
    const apps = lists.apps.map((o) => {
      const ns = o.metadata.namespace ?? "";
      const namespaces = (o.spec?.includedNamespaces ?? []).map((n) => n.namespace).filter(Boolean);
      const mine = points.filter((p) => p.namespace === ns && p.app === o.metadata.name);
      const done = mine.filter((p) => p.done);
      const lastSnapshot = done.find((p) => p.kind === "Snapshot") ?? null;
      const lastBackup = done.find((p) => p.kind === "Backup") ?? null;
      const newest = done[0];
      const exposureMs = newest ? Math.max(0, now - newest.at) : Infinity;
      const sched = schedules.filter((s) => s.namespace === ns && s.app === o.metadata.name);
      const active = sched.filter((s) => s.enabled);
      const lastFailed = mine.length > 0 && FAILED.test(mine[0]?.state ?? "");
      const shortest = Math.min(...active.map((s) => s.periodMs), Infinity);
      const late = Number.isFinite(shortest) && exposureMs > shortest * 2.5;
      let level;
      let tone;
      let sentence;
      if (lastFailed || active.some((s) => s.error)) {
        level = "failing";
        tone = "error";
        sentence = `The last ${mine[0]?.kind.toLowerCase() ?? "run"} failed${mine[0]?.error ? `: ${mine[0].error}` : "."}`;
      } else if (lastBackup && active.length) {
        level = "protected";
        tone = late ? "warn" : "ok";
        sentence = late ? `Backed up on a schedule, but the newest recovery point is ${age(exposureMs)} old.` : `Backed up on a schedule. The newest recovery point is ${age(exposureMs)} old.`;
      } else if (done.length) {
        level = "snapshots-only";
        tone = "warn";
        sentence = !lastBackup ? "Snapshots only. A snapshot lives on the same storage as the data, so it does not survive losing that storage. Add a backup." : "Backed up, but by hand: nothing makes a new recovery point unless someone does. Add a schedule.";
      } else {
        level = "unprotected";
        tone = "warn";
        sentence = active.length ? "A schedule exists, but it has not made a recovery point yet." : "Defined, but nothing has been snapshotted or backed up.";
      }
      let volumes = 0;
      let bytes = 0;
      for (const n of namespaces) {
        const w = byNs.get(n);
        if (w) {
          volumes += w.volumes;
          bytes += w.bytes;
        }
      }
      return {
        name: o.metadata.name,
        namespace: ns,
        namespaces,
        reported: o.status?.protectionState ?? "",
        level,
        tone,
        sentence,
        points: mine,
        lastSnapshot,
        lastBackup,
        exposureMs,
        schedules: sched,
        volumes,
        bytes,
        running: mine.filter((p) => !p.done && p.tone === "info").length,
        object: o
      };
    });
    const coveredNs = new Set(apps.flatMap((a) => a.namespaces));
    const unprotected = workloads.filter((w) => !coveredNs.has(w.namespace)).sort((a, b) => b.bytes - a.bytes || a.namespace.localeCompare(b.namespace));
    const vaults = lists.vaults.map((o) => vault(o, points));
    const restores = lists.restores.map((r) => restore(r.kind, r.item)).sort((a, b) => b.at - a.at);
    const pod = lists.controllerPods[0];
    const controllerReady = lists.controllerPods.some((p) => (p.status?.containerStatuses ?? []).length > 0 && (p.status?.containerStatuses ?? []).every((c) => c.ready));
    const tridentClasses = lists.snapshotClasses.filter((c) => c.driver === "csi.trident.netapp.io");
    const snapshotClass = tridentClasses[0]?.metadata.name ?? "";
    const steps = [
      {
        id: "controller",
        done: controllerReady,
        title: "Trident Protect is running",
        detail: controllerReady ? `Its controller is ready in ${pod?.metadata.namespace ?? "its namespace"}.` : "Its controller pod is not ready, so nothing will be snapshotted or backed up."
      },
      {
        id: "snapshot-class",
        done: tridentClasses.length > 0,
        title: "Trident volumes can be snapshotted",
        detail: tridentClasses.length ? `VolumeSnapshotClass ${snapshotClass} uses Trident’s driver.` : "No VolumeSnapshotClass uses csi.trident.netapp.io. Protect needs one to snapshot a volume."
      },
      {
        id: "vault",
        done: vaults.some((v) => v.tone === "ok"),
        title: "A vault to keep backups in",
        detail: vaults.length ? vaults.some((v) => v.tone === "ok") ? `${vaults.length} AppVault${vaults.length === 1 ? "" : "s"}.` : "No AppVault is available yet. Check its credentials and endpoint." : "An AppVault is an object-store bucket. Backups go there, and so does every snapshot’s metadata."
      },
      {
        id: "application",
        done: apps.length > 0,
        title: "Something to protect",
        detail: apps.length ? `${apps.length} application${apps.length === 1 ? "" : "s"} defined.` : "An Application names the namespaces to protect, and is what snapshots and backups are taken of."
      },
      {
        id: "schedule",
        done: schedules.some((s) => s.enabled),
        title: "Recovery points on a schedule",
        detail: schedules.some((s) => s.enabled) ? `${schedules.filter((s) => s.enabled).length} schedule${schedules.filter((s) => s.enabled).length === 1 ? "" : "s"} running.` : "Without a schedule, a recovery point is only made when someone remembers to."
      }
    ];
    return {
      installed: lists.served,
      namespace: pod?.metadata.namespace ?? lists.vaults[0]?.metadata.namespace ?? "trident-protect",
      version: pod?.metadata.labels?.["app.kubernetes.io/version"] ?? "",
      controllerReady,
      apps: apps.sort((a, b) => toneRank(a.tone) - toneRank(b.tone) || a.name.localeCompare(b.name)),
      vaults,
      schedules,
      points,
      restores,
      mirrors: lists.mirrors,
      workloads,
      unprotected,
      covered: workloads.filter((w) => coveredNs.has(w.namespace)).length,
      steps,
      snapshotClass
    };
  }
  function toneRank(t) {
    return { error: 0, warn: 1, info: 2, ok: 3, "": 4 }[t];
  }
  var RESTORE_KINDS = {
    SnapshotRestore: P_SNAPSHOT_RESTORES,
    BackupRestore: P_BACKUP_RESTORES,
    SnapshotInplaceRestore: P_SNAPSHOT_INPLACE,
    BackupInplaceRestore: P_BACKUP_INPLACE
  };
  function validName(name) {
    return /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(name);
  }

  // src/ui/form.ts
  function field(label, control, hint = "") {
    return el("label", { class: "fld" }, el("span", { class: "fld-label" }, label), control, hint ? el("span", { class: "fld-hint" }, hint) : null);
  }
  function input(value, attrs = {}) {
    const i = el("input", { type: "text", value, spellcheck: "false", autocomplete: "off", ...attrs });
    return i;
  }
  function select(options, value) {
    const s = el("select", {});
    for (const o of options) {
      const opt = el("option", { value: o.value }, o.label);
      if (o.value === value) opt.selected = true;
      s.append(opt);
    }
    return s;
  }
  function need(value, what) {
    const v = value.trim();
    if (!v) throw new Error(`${what} is needed.`);
    return v;
  }
  function needName(value, what) {
    const v = need(value, what);
    if (!validName(v)) throw new Error(`${what} must be lowercase letters, digits and dashes, and start and end with a letter or digit.`);
    return v;
  }

  // src/ui/protect.ts
  async function loadProtect() {
    const lists = emptyProtect();
    try {
      lists.apps = await k8sdockside.list({ kind: P_APPS });
      lists.served = true;
    } catch {
      return lists;
    }
    const restore2 = (kind) => maybeList({ kind: RESTORE_KINDS[kind] }).then((items) => items.map((item) => ({ kind, item })));
    const [vaults, snapshots, backups, schedules, r1, r2, r3, r4, mirrors, classes, pods] = await Promise.all([
      maybeList({ kind: P_VAULTS }),
      maybeList({ kind: P_SNAPSHOTS }),
      maybeList({ kind: P_BACKUPS }),
      maybeList({ kind: P_SCHEDULES }),
      restore2("SnapshotRestore"),
      restore2("BackupRestore"),
      restore2("SnapshotInplaceRestore"),
      restore2("BackupInplaceRestore"),
      maybeList({ kind: P_MIRRORS }),
      maybeList({ kind: SNAPSHOT_CLASSES }),
      maybeList({ kind: PODS, selector: PROTECT_SELECTOR })
    ]);
    Object.assign(lists, {
      vaults,
      snapshots,
      backups,
      schedules,
      restores: [...r1, ...r2, ...r3, ...r4],
      mirrors,
      snapshotClasses: classes,
      controllerPods: pods
    });
    return lists;
  }
  function exposure(ms) {
    if (!Number.isFinite(ms)) return "none";
    const h = ms / 36e5;
    if (h < 1) return `${Math.max(1, Math.round(ms / 6e4))}m`;
    if (h < 48) return `${Math.round(h)}h`;
    return `${Math.round(h / 24)}d`;
  }
  var LEVEL_WORD = {
    protected: "Protected",
    "snapshots-only": "Partly protected",
    unprotected: "Not protected yet",
    failing: "Failing"
  };
  function levelPill(a) {
    return pill(LEVEL_WORD[a.level], a.tone, a.reported ? `Protect reports: ${a.reported}` : "");
  }

  // src/model/clone.ts
  var VOLUME_SNAPSHOTS = "crd:volumesnapshots.snapshot.storage.k8s.io";
  function freeName(base, taken, suffix = "clone") {
    const stem = `${base}-${suffix}`.slice(0, 60).replace(/-+$/, "");
    if (!taken.includes(stem)) return stem;
    for (let i = 2; i < 1e3; i++) {
      const name = `${stem.slice(0, 57)}-${i}`;
      if (!taken.includes(name)) return name;
    }
    return `${stem.slice(0, 50)}-${Date.now().toString(36)}`;
  }
  function cloneSize(src, typed) {
    const original = src.status?.capacity?.storage ?? src.spec?.resources?.requests?.storage ?? "";
    const min = quantity(original);
    const t = typed.trim();
    if (!t) return { request: original, bytes: min, error: "" };
    const request = /^\d+(\.\d+)?$/.test(t) ? `${t}Gi` : t;
    const bytes = quantity(request);
    if (!bytes) return { request, bytes, error: `“${t}” is not a size. Write it like 100Gi or 1Ti.` };
    if (bytes < min) return { request, bytes, error: `A clone cannot be smaller than the original (${original}).` };
    return { request, bytes, error: "" };
  }
  function snapshotObject2(src, name, snapshotClass) {
    return {
      apiVersion: "snapshot.storage.k8s.io/v1",
      kind: "VolumeSnapshot",
      metadata: { name, namespace: src.metadata.namespace },
      spec: { ...snapshotClass ? { volumeSnapshotClassName: snapshotClass } : {}, source: { persistentVolumeClaimName: src.metadata.name } }
    };
  }
  function cloneObject(src, form) {
    const size2 = cloneSize(src, form.size);
    const dataSource = form.source.kind === "claim" ? { kind: "PersistentVolumeClaim", name: src.metadata.name } : { apiGroup: "snapshot.storage.k8s.io", kind: "VolumeSnapshot", name: form.source.snapshotName };
    return {
      apiVersion: "v1",
      kind: "PersistentVolumeClaim",
      metadata: {
        name: form.name,
        namespace: src.metadata.namespace,
        annotations: { "k8sdockside.io/cloned-from": `${src.metadata.name}${form.source.kind === "claim" ? "" : ` via snapshot ${form.source.snapshotName}`}` }
      },
      spec: {
        ...src.spec?.storageClassName !== void 0 ? { storageClassName: src.spec.storageClassName } : {},
        accessModes: src.spec?.accessModes?.length ? src.spec.accessModes : ["ReadWriteOnce"],
        ...src.spec?.volumeMode ? { volumeMode: src.spec.volumeMode } : {},
        resources: { requests: { storage: size2.request } },
        dataSource
      }
    };
  }
  function snapshotsOf(src, all) {
    return all.filter((s) => s.metadata.namespace === src.metadata.namespace && s.spec?.source?.persistentVolumeClaimName === src.metadata.name).sort((a, b) => Date.parse(b.status?.creationTime ?? b.metadata.creationTimestamp ?? "") - Date.parse(a.status?.creationTime ?? a.metadata.creationTimestamp ?? ""));
  }

  // src/ui/clone.ts
  async function cloneContext(claim) {
    const ns = claim.metadata.namespace ?? "";
    const [claims, snapshots, classes] = await Promise.all([
      maybeList({ kind: PVCS, namespace: ns }),
      maybeList({ kind: VOLUME_SNAPSHOTS, namespace: ns }),
      maybeList({ kind: SNAPSHOT_CLASSES })
    ]);
    return {
      claims,
      snapshots: snapshotsOf(claim, snapshots),
      classes: classes.filter((c) => c.driver === CSI_DRIVER)
    };
  }
  function fields(claim, ctx, start2, snapshot = "") {
    const taken = ctx.claims.map((c) => c.metadata.name);
    const ready = ctx.snapshots.filter((s) => s.status?.readyToUse);
    const routes = [
      { value: "claim", label: "Clone it directly — fastest" },
      { value: "new-snapshot", label: "Snapshot it first, then clone — keeps the snapshot" }
    ];
    if (ready.length) routes.push({ value: "snapshot", label: "From a snapshot it already has" });
    const route = select(routes, ready.length || start2 !== "snapshot" ? start2 : "claim");
    const name = input(freeName(claim.metadata.name, taken));
    const original = claim.status?.capacity?.storage ?? claim.spec?.resources?.requests?.storage ?? "";
    const sizeIn = input("", { placeholder: `${original} (same as the original)` });
    const sizeNote = el("span", { class: "fld-hint" });
    const snapName = input(freeName(claim.metadata.name, ctx.snapshots.map((s) => s.metadata.name), "snap"));
    const snapClass = select(
      ctx.classes.length ? ctx.classes.map((c) => ({ value: c.metadata.name, label: c.metadata.name })) : [{ value: "", label: "the cluster’s default class" }],
      ctx.classes.find((c) => c.metadata.annotations?.["snapshot.storage.kubernetes.io/is-default-class"] === "true")?.metadata.name ?? ctx.classes[0]?.metadata.name ?? ""
    );
    const existing = select(
      ready.map((s) => ({ value: s.metadata.name, label: `${s.metadata.name}${s.status?.restoreSize ? ` · ${s.status.restoreSize}` : ""}${s.status?.creationTime ? ` · ${new Date(s.status.creationTime).toLocaleString()}` : ""}` })),
      snapshot || ready[0]?.metadata.name || ""
    );
    const why = el("p", { class: "note" });
    const rows = {
      snapName: field("Snapshot name", snapName),
      snapClass: field("Snapshot class", snapClass),
      existing: field("Snapshot", existing)
    };
    const sync = () => {
      const r = route.value;
      rows.snapName.hidden = r !== "new-snapshot";
      rows.snapClass.hidden = r !== "new-snapshot";
      rows.existing.hidden = r !== "snapshot";
      why.textContent = r === "claim" ? "Trident asks the array for a clone of the volume as it is now. On ONTAP that is a FlexClone: ready in seconds, and it uses no extra space until the two start to differ." : r === "new-snapshot" ? "Takes a VolumeSnapshot now, then clones from it. The snapshot stays, so you can make more copies of this moment, or go back to it." : "Clones the volume as it was when the snapshot was taken.";
      const s = cloneSize(claim, sizeIn.value);
      sizeNote.textContent = s.error || (sizeIn.value.trim() ? `${size(s.bytes)}.` : "Leave empty for the same size. It can be larger, never smaller.");
      sizeNote.classList.toggle("tone-error", !!s.error);
    };
    route.addEventListener("change", sync);
    sizeIn.addEventListener("input", sync);
    sync();
    const nodes = [
      field("How", route),
      why,
      field("New claim", name, `In ${claim.metadata.namespace}, on ${claim.spec?.storageClassName ?? "the same class"} — a clone stays in its namespace and class.`),
      el("label", { class: "fld" }, el("span", { class: "fld-label" }, "Size"), sizeIn, sizeNote),
      rows.snapName,
      rows.snapClass,
      rows.existing
    ];
    const build = () => {
      const r = route.value;
      const newName = needName(name.value, "The new claim’s name");
      if (taken.includes(newName)) throw new Error(`${newName} already exists in ${claim.metadata.namespace}.`);
      const s = cloneSize(claim, sizeIn.value);
      if (s.error) throw new Error(s.error);
      let source = { kind: "claim" };
      let snap = null;
      if (r === "new-snapshot") {
        const sn = needName(snapName.value, "The snapshot’s name");
        source = { kind: "new-snapshot", snapshotName: sn, snapshotClass: snapClass.value };
        snap = snapshotObject2(claim, sn, snapClass.value);
      } else if (r === "snapshot") {
        if (!existing.value) throw new Error("Pick a snapshot.");
        source = { kind: "snapshot", snapshotName: existing.value };
      }
      return { snapshot: snap, claim: cloneObject(claim, { name: newName, size: sizeIn.value, source }), name: newName };
    };
    return { nodes, build };
  }
  async function make(claim, objects) {
    const ns = claim.metadata.namespace ?? "";
    if (objects.snapshot) await k8sdockside.create({ kind: VOLUME_SNAPSHOTS, namespace: ns, object: objects.snapshot });
    await k8sdockside.create({ kind: PVCS, namespace: ns, object: objects.claim });
  }
  async function cloneInline(host, claim, start2, snapshot = "") {
    const ctx = await cloneContext(claim);
    const f = fields(claim, ctx, start2, snapshot);
    return new Promise((resolve) => {
      const error = el("p", { class: "dlg-error", role: "alert" });
      const go = el("button", { type: "submit", class: "btn btn-primary" }, "Clone");
      const cancel = el("button", { type: "button", class: "btn" }, "Cancel");
      const form = el("form", { class: "inline-form" }, el("h3", {}, `Clone ${claim.metadata.name}`), ...f.nodes, error, el("div", { class: "dlg-buttons" }, cancel, go));
      cancel.addEventListener("click", () => {
        replace(host);
        resolve(null);
      });
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        error.textContent = "";
        go.disabled = true;
        let made = "";
        try {
          const objects = f.build();
          made = objects.name;
          make(claim, objects).then(
            () => {
              replace(host);
              resolve(made);
            },
            (err) => {
              const m = err instanceof Error ? err.message : String(err);
              if (!/declined/.test(m)) error.textContent = m;
              go.disabled = false;
            }
          );
        } catch (err) {
          error.textContent = err instanceof Error ? err.message : String(err);
          go.disabled = false;
        }
      });
      replace(host, form);
      form.querySelector("select, input")?.focus();
    });
  }
  function follow(host, namespace, name) {
    const started = Date.now();
    const line = el("div", { class: "follow" });
    host.append(line);
    const tick = async () => {
      let phase = "";
      try {
        const pvc = await k8sdockside.get({ kind: PVCS, namespace, name });
        phase = pvc.status?.phase ?? "Pending";
      } catch {
        phase = "Pending";
      }
      const open = el("button", { type: "button", class: "btn" }, "Open");
      open.addEventListener("click", () => void k8sdockside.open({ kind: PVCS, namespace, name }));
      if (phase === "Bound") {
        replace(line, pill("Bound", "ok"), el("span", {}, `${name} is ready.`), open);
        return;
      }
      const events = await maybeList({ kind: "events", namespace });
      const latest = events.filter((e) => e.involvedObject?.name === name).sort((a, b) => Date.parse(b.lastTimestamp ?? b.eventTime ?? "") - Date.parse(a.lastTimestamp ?? a.eventTime ?? ""))[0];
      replace(
        line,
        el("span", { class: "spin", "aria-hidden": "true" }),
        pill(phase, latest?.type === "Warning" ? "warn" : "info"),
        el("span", { class: "follow-text" }, latest?.message ? latest.message : `Cloning into ${name}…`),
        open
      );
      if (Date.now() - started < 10 * 6e4) setTimeout(() => void tick(), 2500);
    };
    void tick();
  }
  async function snapshotNow(claim) {
    const ctx = await cloneContext(claim);
    const name = freeName(claim.metadata.name, ctx.snapshots.map((s) => s.metadata.name), "snap");
    const cls = ctx.classes.find((c) => c.metadata.annotations?.["snapshot.storage.kubernetes.io/is-default-class"] === "true")?.metadata.name ?? ctx.classes[0]?.metadata.name ?? "";
    try {
      await k8sdockside.create({ kind: VOLUME_SNAPSHOTS, namespace: claim.metadata.namespace ?? "", object: snapshotObject2(claim, name, cls) });
      return name;
    } catch (err) {
      if (err instanceof Error && /declined/.test(err.message)) return null;
      throw err;
    }
  }
  async function claimTools(claim) {
    const ns = claim.metadata.namespace ?? "";
    const formSlot = el("div", {});
    const followSlot = el("div", {});
    const list = el("div", { class: "snaps" });
    const error = el("p", { class: "dlg-error" });
    const openForm = (route, snapshot = "") => {
      error.textContent = "";
      void cloneInline(formSlot, claim, route, snapshot).then((made) => {
        if (made) follow(followSlot, ns, made);
      }, (err) => error.textContent = String(err));
    };
    const drawSnaps = async () => {
      const ctx = await cloneContext(claim);
      if (!ctx.snapshots.length) {
        replace(list, el("span", { class: "faint" }, "No snapshots of this claim."));
        return;
      }
      replace(
        list,
        ...ctx.snapshots.slice(0, 8).map((s) => {
          const ready = !!s.status?.readyToUse;
          const from = el("button", { type: "button", class: "btn" }, "Clone from this");
          from.disabled = !ready;
          from.addEventListener("click", () => openForm("snapshot", s.metadata.name));
          const when = s.status?.creationTime ?? s.metadata.creationTimestamp;
          return el(
            "div",
            { class: "snap-row" },
            el("span", { class: "mono snap-name" }, s.metadata.name),
            pill(ready ? "ready" : s.status?.error?.message ? "failed" : "not ready", ready ? "ok" : s.status?.error?.message ? "error" : "info", s.status?.error?.message ?? ""),
            el("span", { class: "faint" }, [s.status?.restoreSize, when ? new Date(when).toLocaleString() : ""].filter(Boolean).join(" · ")),
            from
          );
        })
      );
    };
    const clone = el("button", { type: "button", class: "btn btn-primary" }, "Clone…");
    clone.addEventListener("click", () => openForm("claim"));
    const snap = el("button", { type: "button", class: "btn" }, "Take a snapshot");
    snap.addEventListener("click", () => {
      error.textContent = "";
      void snapshotNow(claim).then(
        (made) => {
          if (made) setTimeout(() => void drawSnaps(), 1500);
        },
        (err) => error.textContent = err instanceof Error ? err.message : String(err)
      );
    });
    await drawSnaps();
    const refresher = setInterval(() => void drawSnaps().catch(() => void 0), 1e4);
    addEventListener("pagehide", () => clearInterval(refresher));
    return el(
      "div",
      { class: "claim-tools" },
      el("div", { class: "claim-tools-bar" }, clone, snap, el("span", { class: "faint" }, "Copies of this volume, made by the array.")),
      error,
      formSlot,
      followSlot,
      el("h3", { style: "margin-top:10px" }, "Snapshots"),
      list
    );
  }

  // src/pages/pvc.ts
  start("panel", async () => {
    const host = byId("panel");
    const claim = await k8sdockside.object();
    const lists = await loadLists(["configs", "backends", "volumes", "snapshots", "pvs", "publications", "mirrors", "orchestrators"]);
    const pv = lists.pvs.find((p) => p.metadata.name === claim.spec?.volumeName);
    if (!pv) {
      replace(host, nothing(claim.status?.phase === "Pending" ? "Not bound yet. If its class is a Trident one and it stays Pending, the Trident dashboard says why." : "This claim has no volume bound to it."));
      return;
    }
    if (!isTridentPV(pv)) {
      replace(host, nothing(`Not a Trident volume: ${pv.spec?.csi?.driver ?? "an in-tree or other driver"} provisioned it.`));
      return;
    }
    const inv = inventory({ ...lists, claims: [claim] });
    const handle = pv.spec?.csi?.volumeHandle || pv.metadata.name;
    const volume = inv.volumes.find((v) => v.name === handle);
    if (!volume) {
      replace(host, nothing(`Trident has no record of ${handle}. The volume may have been deleted from the array or never imported.`, "alert"));
      return;
    }
    const backend = inv.backends.find((b) => b.key === volume.backendKey);
    const share = backend ? percent(volume.bytes, backend.bytes) : 0;
    replace(
      host,
      el(
        "div",
        { class: "panel-head" },
        backend ? badge(backend) : null,
        el("div", {}, el("div", { class: "panel-title" }, `${size(volume.bytes)} ${volume.protocol} volume`), el("div", { class: "panel-sub" }, backend ? `on ${backend.name} · ${backend.driver.label}` : "its backend is gone")),
        el("span", { class: "spacer" }),
        pill(volume.state, volume.tone),
        volume.mirrored ? pill(`mirror ${volume.mirrored}`, "info") : null
      ),
      el(
        "div",
        { class: "panel-grid" },
        facts([
          ["On the array", el("span", { class: "mono" }, volume.internalName || "—")],
          ["Backend", backend ? openName(backend.name, backendRef(backend)) : "missing"],
          ["Pool", el("span", { class: "mono" }, volume.pool || "—")],
          ["Target", backend?.target || "—"]
        ]),
        facts([
          ["Access", `${volume.accessMode || "—"} · ${volume.volumeMode}`],
          ["Attached to", volume.nodes.length ? volume.nodes.join(", ") : "no node"],
          ["Snapshots", volume.snapshots ? `${volume.snapshots}${volume.snapshotBytes ? `, ${size(volume.snapshotBytes)}` : ""}` : "none"],
          ["Origin", volume.clonedFrom ? `clone of ${volume.clonedFrom}` : volume.imported ? "imported from the array" : "provisioned by Trident"]
        ])
      ),
      backend ? el("div", { style: "margin-top:10px" }, el("div", { class: "faint", style: "font-size:11.5px;margin-bottom:4px" }, `${share.toFixed(share < 1 ? 1 : 0)}% of what ${backend.name} has provisioned`), meter(share, "info")) : null
    );
    host.prepend(await claimTools(claim));
    const ns = claim.metadata.namespace ?? "";
    const protect = await loadProtect();
    if (!protect.served) return;
    const view = protectView(protect, [{ namespace: ns, volumes: 1, bytes: volume.bytes }]);
    const app = view.apps.find((a) => a.namespaces.includes(ns));
    const go = el("button", { type: "button", class: "btn" }, app ? "Protection" : "Protect it");
    go.addEventListener("click", () => void k8sdockside.openView("protect"));
    host.append(
      el(
        "div",
        { class: `protect-line t-${app ? app.tone || "none" : "warn"}` },
        el("span", { class: "protect-line-text" }, app ? `Protected by ${app.name} · newest recovery point ${exposure(app.exposureMs)} old` : `Not protected: no Trident Protect application covers ${ns}.`),
        app ? levelPill(app) : null,
        go
      )
    );
  });
})();
