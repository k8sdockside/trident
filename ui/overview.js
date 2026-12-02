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

  // src/model/attention.ts
  var RANK = { error: 0, warn: 1, info: 2, ok: 3, "": 4 };
  function issues(inv) {
    const out = [];
    const orc = inv.orchestrator;
    if (orc && orc.tone !== "ok") {
      out.push({
        tone: orc.tone,
        title: /^(installed|running)$/i.test(orc.status) ? "Not every Trident pod is ready" : `Trident is ${orc.status.toLowerCase()}`,
        detail: orc.message || `${orc.controllerReady} of ${orc.controllerTotal} controller pods ready, ${orc.nodeReady} of ${orc.nodeTotal} node pods ready.`,
        ref: { kind: ORCHESTRATORS, namespace: "", name: orc.name }
      });
    }
    if (orc && orc.controllerTotal > 0 && orc.controllerReady === 0) {
      out.push({
        tone: "error",
        title: "The Trident controller is not ready",
        detail: "No volume can be created, deleted, resized or attached until it is.",
        ref: null
      });
    }
    for (const b of inv.backends) {
      if (b.tone === "ok") continue;
      const ref = b.tbc ? { kind: BACKEND_CONFIGS, namespace: b.tbc.metadata.namespace ?? "", name: b.tbc.metadata.name } : b.tbe ? { kind: BACKENDS, namespace: b.tbe.metadata.namespace ?? "", name: b.tbe.metadata.name } : null;
      const title = b.suspended ? `Backend ${b.name} is suspended` : b.tbe ? `Backend ${b.name} is ${b.state}` : `Backend config ${b.name} has no backend`;
      out.push({ tone: b.tone, title, detail: b.sentence, ref });
    }
    for (const v of inv.volumes) {
      if (v.tone === "ok") continue;
      const why = v.orphaned ? "Trident no longer finds it on the storage: it is orphaned." : !v.backendKey ? "The backend it was on is gone, so nothing can manage it." : `Trident reports it ${v.state}.`;
      out.push({
        tone: v.tone,
        title: `Volume ${v.claim ? `${v.claim.namespace}/${v.claim.name}` : v.name}`,
        detail: why,
        ref: { kind: VOLUMES, namespace: inv.orchestrator?.namespace ?? "", name: v.name }
      });
    }
    for (const claim of inv.pendingClaims) {
      out.push({
        tone: "warn",
        title: `Claim ${claim.metadata.namespace}/${claim.metadata.name} is pending`,
        detail: `Waiting on ${claim.spec?.storageClassName}. Usually no backend matches the class, or the backend refused the size.`,
        ref: { kind: PVCS, namespace: claim.metadata.namespace ?? "", name: claim.metadata.name }
      });
    }
    for (const n of inv.nodes) {
      if (n.pod && !n.podReady) {
        out.push({
          tone: "error",
          title: `The Trident node pod on ${n.name} is not ready`,
          detail: `${n.volumes.length} volume(s) are published there; nothing new can mount on it.`,
          ref: { kind: "pods", namespace: n.pod.metadata.namespace ?? "", name: n.pod.metadata.name }
        });
      }
      if (n.publicationState === "dirty" || n.publicationState === "cleanable") {
        out.push({
          tone: n.publicationState === "dirty" ? "warn" : "info",
          title: `Node ${n.name} publications are ${n.publicationState}`,
          detail: n.publicationState === "dirty" ? "Trident force-detached volumes from it. No new volume is published there until it is marked clean." : "The node is back; Trident will clean up its stale attachments and then trust it again.",
          ref: { kind: NODES, namespace: inv.orchestrator?.namespace ?? "", name: n.name }
        });
      }
    }
    return out.sort((a, b) => (RANK[a.tone] ?? 9) - (RANK[b.tone] ?? 9) || a.title.localeCompare(b.title));
  }

  // src/model/growth.ts
  function growth(volumes, backends, now = Date.now(), samples = 72, max = 7) {
    const dated = volumes.map((v) => ({ v, t: Date.parse(v.created) })).filter((d) => Number.isFinite(d.t)).sort((a, b) => a.t - b.t);
    if (dated.length === 0) return { times: [], series: [], total: 0 };
    const start2 = dated[0]?.t ?? now;
    const span = Math.max(now - start2, 6e4);
    const from = start2 - span * 0.02;
    const times = Array.from({ length: samples }, (_, i) => from + (now - from) * i / (samples - 1));
    const ranked = [...backends].sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
    const kept = new Set(ranked.slice(0, backends.length > max ? max - 1 : max).map((b) => b.key));
    const series = /* @__PURE__ */ new Map();
    for (const b of backends) {
      if (kept.has(b.key) && b.volumes.length > 0) series.set(b.key, { key: b.key, name: b.name, color: b.color, values: new Array(samples).fill(0) });
    }
    const other = { key: "other", name: "Other backends", color: 7, values: new Array(samples).fill(0) };
    const orphan = { key: "none", name: "No backend", color: 7, values: new Array(samples).fill(0) };
    for (const { v, t } of dated) {
      const target = series.get(v.backendKey) ?? (v.backendKey ? other : orphan);
      for (let i = 0; i < samples; i++) if ((times[i] ?? 0) >= t) target.values[i] = (target.values[i] ?? 0) + v.bytes;
    }
    const list = [...series.values()].sort((a, b) => a.color - b.color);
    if (other.values.some((x) => x > 0)) list.push(other);
    if (orphan.values.some((x) => x > 0)) list.push(orphan);
    return { times, series: list, total: dated.reduce((n, d) => n + d.v.bytes, 0) };
  }
  function addedSince(volumes, days, now = Date.now()) {
    const cut = now - days * 864e5;
    let bytes = 0;
    let count = 0;
    for (const v of volumes) {
      const t = Date.parse(v.created);
      if (Number.isFinite(t) && t >= cut) {
        bytes += v.bytes;
        count++;
      }
    }
    return { bytes, count };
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
  function compact(n) {
    if (n < 1e3) return String(n);
    if (n < 1e6) return `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0).replace(/\.0$/, "")}k`;
    return `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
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

  // src/model/treemap.ts
  function worst(row, side) {
    const sum = row.reduce((a, b) => a + b, 0);
    if (sum <= 0 || side <= 0) return Infinity;
    const max = Math.max(...row);
    const min = Math.min(...row);
    const s2 = side * side;
    const sum2 = sum * sum;
    return Math.max(s2 * max / sum2, sum2 / (s2 * min));
  }
  function treemap(items, value, box) {
    const entries = items.map((item) => ({ item, value: Math.max(0, value(item)) })).filter((e) => e.value > 0).sort((a, b) => b.value - a.value);
    const total = entries.reduce((n, e) => n + e.value, 0);
    if (total === 0 || box.w <= 0 || box.h <= 0) return [];
    const scale = box.w * box.h / total;
    const areas = entries.map((e) => e.value * scale);
    const out = [];
    let free = { ...box };
    let i = 0;
    while (i < areas.length) {
      const side = Math.min(free.w, free.h);
      const row = [areas[i] ?? 0];
      let j = i + 1;
      while (j < areas.length && worst([...row, areas[j] ?? 0], side) <= worst(row, side)) {
        row.push(areas[j] ?? 0);
        j++;
      }
      const sum = row.reduce((a, b) => a + b, 0);
      const horizontal = free.w >= free.h;
      const thickness = sum / side;
      let offset = 0;
      row.forEach((area, k) => {
        const length = area / thickness;
        const entry = entries[i + k];
        if (!entry) return;
        out.push(
          horizontal ? { x: free.x, y: free.y + offset, w: thickness, h: length, item: entry.item, value: entry.value } : { x: free.x + offset, y: free.y, w: length, h: thickness, item: entry.item, value: entry.value }
        );
        offset += length;
      });
      free = horizontal ? { x: free.x + thickness, y: free.y, w: free.w - thickness, h: free.h } : { x: free.x, y: free.y + thickness, w: free.w, h: free.h - thickness };
      i = j;
    }
    return out;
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

  // src/ui/dom.ts
  function svgEl(tag, attrs = {}, ...children) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
    for (const child of children) node.append(typeof child === "string" ? document.createTextNode(child) : child);
    return node;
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
  function dot(tone) {
    return el("span", { class: `dot t-${tone || "none"}`, "aria-hidden": "true" });
  }
  function swatch(color) {
    return el("span", { class: `swatch c-${color}`, "aria-hidden": "true" });
  }
  function pill(text, tone = "", title = "") {
    return el("span", { class: `pill t-${tone || "none"}`, ...title ? { title } : {} }, text);
  }
  function clickable(node, onPick, label = "") {
    node.classList.add("pick");
    node.setAttribute("role", "button");
    node.setAttribute("tabindex", "0");
    if (label) node.setAttribute("aria-label", label);
    node.addEventListener("click", onPick);
    node.addEventListener("keydown", (event) => {
      const key = event.key;
      if (key === "Enter" || key === " ") {
        event.preventDefault();
        onPick();
      }
    });
    return node;
  }
  function heading(title, note, ...extra) {
    return el(
      "header",
      { class: "page-head" },
      el("img", { class: "mark", src: "logo.png", alt: "", width: 30, height: 30 }),
      el("div", { class: "page-title" }, el("h1", {}, title), note ? el("p", { class: "note" }, note) : null),
      el("div", { class: "spacer" }),
      ...extra
    );
  }
  function stat(opts) {
    const tile = el(
      "div",
      { class: `stat${opts.color !== void 0 ? ` c-${opts.color}` : ""}` },
      el("div", { class: "stat-top" }, el("span", { class: "stat-icon" }, icon(opts.icon)), el("span", { class: "stat-label" }, opts.label)),
      el("div", { class: `stat-value${opts.tone ? ` tone-${opts.tone}` : ""}` }, opts.value),
      opts.note ? el("div", { class: "stat-note" }, opts.note) : null,
      opts.extra ?? null
    );
    if (opts.onPick) clickable(tile, opts.onPick, opts.label);
    return tile;
  }
  function card(title, note, body, options = {}) {
    return el(
      "section",
      { class: `card ${options.className ?? ""}`.trim() },
      el(
        "div",
        { class: "card-head" },
        el("div", { class: "card-titles" }, el("h2", {}, options.icon ? icon(options.icon, "ico h2-ico") : null, title), note ? el("p", { class: "note" }, note) : null),
        options.actions ? el("div", { class: "card-actions" }, ...options.actions) : null
      ),
      ...body
    );
  }
  function nothing(message, iconName = "info") {
    return el("div", { class: "empty" }, icon(iconName), el("span", {}, message));
  }
  function segments(parts, whole = parts.reduce((n, p) => n + p.value, 0), className = "seg") {
    const bar = el("div", { class: className });
    for (const part of parts) {
      if (part.value <= 0) continue;
      const piece = el("span", { class: `seg-part ${part.color !== void 0 ? `c-${part.color}` : `t-${part.tone || "none"}`}`, title: part.title ?? part.label });
      piece.style.flexBasis = `${percent(part.value, whole)}%`;
      bar.append(piece);
    }
    return bar;
  }
  function donut(parts, options = { centre: "", unit: "" }) {
    const total = parts.reduce((n, p) => n + p.value, 0);
    const R = 52;
    const STROKE = 14;
    const C = 2 * Math.PI * R;
    const gap = parts.filter((p) => p.value > 0).length > 1 ? 2.5 : 0;
    const drawing = svgEl("svg", { viewBox: "0 0 128 128", class: "donut-svg", role: "img", "aria-label": `${options.centre} ${options.unit}` });
    drawing.append(svgEl("circle", { cx: 64, cy: 64, r: R, class: "donut-track", fill: "none", "stroke-width": STROKE }));
    let offset = 0;
    for (const part of parts) {
      if (part.value <= 0 || total <= 0) continue;
      const fraction = part.value / total;
      const length = Math.max(0.5, fraction * C - gap);
      const arc = svgEl("circle", {
        cx: 64,
        cy: 64,
        r: R,
        fill: "none",
        "stroke-width": STROKE,
        class: `donut-arc ${part.color !== void 0 ? `c-${part.color}` : `t-${part.tone || "none"}`}`,
        "stroke-dasharray": `${length.toFixed(2)} ${C.toFixed(2)}`,
        "stroke-dashoffset": `${(-offset * C).toFixed(2)}`,
        transform: "rotate(-90 64 64)"
      });
      arc.append(svgEl("title", {}, `${part.label}: ${options.format ? options.format(part.value) : part.value}`));
      drawing.append(arc);
      offset += fraction;
    }
    const legend = el("ul", { class: "legend" });
    for (const part of parts) {
      const row = el(
        "li",
        { class: part.value === 0 ? "legend-row zero" : "legend-row" },
        part.color !== void 0 ? swatch(part.color) : dot(part.tone ?? ""),
        el("span", { class: "legend-label" }, part.label),
        el("span", { class: "legend-count" }, options.format ? options.format(part.value) : String(part.value)),
        el("span", { class: "legend-share" }, total > 0 ? `${Math.round(part.value / total * 100)}%` : "")
      );
      if (options.onPick && part.value > 0) clickable(row, () => options.onPick?.(part.label));
      legend.append(row);
    }
    return el(
      "div",
      { class: "donut" },
      el("div", { class: "donut-holder" }, drawing, el("div", { class: "donut-centre" }, el("span", { class: "donut-total" }, options.centre), el("span", { class: "donut-unit" }, options.unit))),
      legend
    );
  }
  function gauge(value, tone, label, sub) {
    const R = 40;
    const C = Math.PI * R;
    const v = Math.max(0, Math.min(100, value));
    const drawing = svgEl("svg", { viewBox: "0 0 100 58", class: "gauge-svg", "aria-hidden": "true" });
    drawing.append(svgEl("path", { d: "M10 50 A40 40 0 0 1 90 50", class: "gauge-track", fill: "none", "stroke-width": 9, "stroke-linecap": "round" }));
    if (v > 0) {
      drawing.append(
        svgEl("path", {
          d: "M10 50 A40 40 0 0 1 90 50",
          class: `gauge-arc t-${tone || "none"}`,
          fill: "none",
          "stroke-width": 9,
          "stroke-linecap": "round",
          "stroke-dasharray": `${(v / 100 * C).toFixed(2)} ${C.toFixed(2)}`
        })
      );
    }
    return el("div", { class: "gauge", role: "img", "aria-label": `${label}: ${sub}` }, drawing, el("div", { class: "gauge-value" }, label), el("div", { class: "gauge-sub" }, sub));
  }
  function segmented(options, current, onPick, aria = "") {
    const group = el("div", { class: "segmented", role: "radiogroup", ...aria ? { "aria-label": aria } : {} });
    for (const option of options) {
      const b = el("button", { type: "button", class: option.value === current ? "on" : "", role: "radio", "aria-checked": option.value === current ? "true" : "false" }, option.label);
      b.addEventListener("click", () => {
        for (const other of group.querySelectorAll("button")) {
          other.classList.remove("on");
          other.setAttribute("aria-checked", "false");
        }
        b.classList.add("on");
        b.setAttribute("aria-checked", "true");
        onPick(option.value);
      });
      group.append(b);
    }
    return group;
  }
  function barList(rows, format) {
    const max = Math.max(1, ...rows.map((r) => r.value));
    const list = el("ul", { class: "bars" });
    for (const row of rows) {
      const track = el("div", { class: "bar-track" });
      if (row.parts && row.parts.length > 0) {
        const inner = segments(row.parts, row.value, "seg bar-seg");
        inner.style.width = `${percent(row.value, max)}%`;
        track.append(inner);
      } else {
        const fill = el("span", { class: `bar-fill ${row.color !== void 0 ? `c-${row.color}` : `t-${row.tone || "info"}`}` });
        fill.style.width = `${Math.max(row.value > 0 ? 1 : 0, percent(row.value, max))}%`;
        track.append(fill);
      }
      const item = el(
        "li",
        { class: "bar-row" },
        el("span", { class: "bar-label" }, row.color !== void 0 ? swatch(row.color) : null, el("span", { class: "bar-name" }, row.label), row.note ? el("span", { class: "bar-note" }, row.note) : null),
        track,
        el("span", { class: "bar-value" }, format(row.value))
      );
      if (row.onPick) clickable(item, row.onPick, row.label);
      list.append(item);
    }
    return list;
  }

  // src/ui/charts.ts
  function formatter(unit) {
    switch (unit) {
      case "bytes":
        return size;
      case "bytes/s":
        return (n) => `${size(n)}/s`;
      case "ops/s":
        return (n) => `${n >= 100 ? Math.round(n) : n.toFixed(n >= 10 ? 1 : 2)}/s`;
      case "percent":
        return (n) => `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`;
      case "seconds":
        return (n) => n < 1 ? `${(n * 1e3).toFixed(n < 0.01 ? 1 : 0)} ms` : `${n.toFixed(n < 10 ? 2 : 0)} s`;
      case "count":
        return (n) => Number.isInteger(n) ? compact(n) : n.toFixed(1);
      default:
        return (n) => Math.abs(n) >= 1e3 ? compact(Math.round(n)) : String(Math.round(n * 100) / 100);
    }
  }
  function niceScale(max, ticks = 4, unit = "") {
    if (!(max > 0)) return { max: 1, step: 0.25 };
    if (unit === "bytes" || unit === "bytes/s") {
      const exp = Math.floor(Math.log(max) / Math.log(1024));
      const base = 1024 ** Math.max(0, exp);
      const raw2 = max / base / ticks;
      const nice2 = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024].find((n) => n >= raw2) ?? raw2;
      const step2 = nice2 * base;
      return { max: step2 * Math.ceil(max / step2), step: step2 };
    }
    const raw = max / ticks;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const norm = raw / mag;
    const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
    const step = nice * mag;
    return { max: step * Math.ceil(max / step), step };
  }
  function timeLabel(t, span) {
    const d = new Date(t);
    if (span <= 2 * 864e5) return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    if (span <= 120 * 864e5) return d.toLocaleDateString(void 0, { month: "short", day: "numeric" });
    return d.toLocaleDateString(void 0, { month: "short", year: "numeric" });
  }
  function fullTime(t, span) {
    const d = new Date(t);
    return span <= 2 * 864e5 ? d.toLocaleTimeString(void 0, { hour: "2-digit", minute: "2-digit" }) : d.toLocaleString(void 0, { dateStyle: "medium", timeStyle: "short" });
  }
  function responsive(host, draw) {
    let last = -1;
    const paint = () => {
      const width = Math.round(host.clientWidth) || 640;
      if (width === last) return;
      last = width;
      replace(host, draw(width));
    };
    paint();
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => paint()).observe(host);
    else setTimeout(paint, 0);
    return host;
  }
  var PAD = { top: 12, right: 14, bottom: 26, left: 58 };
  function timeChart(opts) {
    const host = el("div", { class: "tchart" });
    const height = opts.height ?? 220;
    const fmt = formatter(opts.unit);
    const n = opts.times.length;
    if (n < 2 || opts.series.length === 0) {
      host.append(el("div", { class: "chart-empty" }, opts.empty ?? "Nothing to draw yet."));
      return host;
    }
    const tops = [];
    const bottoms = [];
    const running = new Array(n).fill(0);
    for (const s of opts.series) {
      if (opts.stacked) {
        bottoms.push([...running]);
        const top = s.values.map((v, i) => running[i] = (running[i] ?? 0) + (v ?? 0));
        tops.push(top);
      } else {
        bottoms.push(new Array(n).fill(0));
        tops.push(s.values);
      }
    }
    const peak = Math.max(0, ...tops.flat().filter((v) => v !== null));
    const scale = niceScale(peak * 1.05, 4, opts.unit);
    const t0 = opts.times[0] ?? 0;
    const t1 = opts.times[n - 1] ?? 1;
    const span = Math.max(1, t1 - t0);
    const legend = opts.series.length > 1 ? el("ul", { class: "chart-legend" }, ...opts.series.map((s) => el("li", {}, swatch(s.color), el("span", {}, s.name), el("strong", { class: "legend-last" }, fmt(lastValue(s.values) ?? 0))))) : null;
    const plot = el("div", { class: "tchart-plot" });
    plot.style.height = `${height}px`;
    host.append(plot);
    if (legend) host.append(legend);
    responsive(plot, (width) => {
      const W = width;
      const H = height;
      const iw = Math.max(10, W - PAD.left - PAD.right);
      const ih = H - PAD.top - PAD.bottom;
      const x = (t) => PAD.left + (t - t0) / span * iw;
      const y = (v) => PAD.top + ih - v / scale.max * ih;
      const root = svgEl("svg", { width: W, height: H, class: "tchart-svg", role: "img", "aria-label": opts.series.map((s) => `${s.name} ${fmt(lastValue(s.values) ?? 0)}`).join(", ") });
      for (let v = 0; v <= scale.max + scale.step / 2; v += scale.step) {
        root.append(svgEl("line", { x1: PAD.left, x2: W - PAD.right, y1: y(v), y2: y(v), class: v === 0 ? "axis" : "grid" }));
        root.append(svgEl("text", { x: PAD.left - 8, y: y(v) + 3.5, class: "tick", "text-anchor": "end" }, fmt(v)));
      }
      const xticks = Math.max(2, Math.min(6, Math.floor(iw / 110)));
      for (let i = 0; i <= xticks; i++) {
        const t = t0 + span * i / xticks;
        root.append(svgEl("text", { x: x(t), y: H - 7, class: "tick", "text-anchor": i === 0 ? "start" : i === xticks ? "end" : "middle" }, timeLabel(t, span)));
      }
      opts.series.forEach((s, si) => {
        const top = tops[si] ?? [];
        const bottom = bottoms[si] ?? [];
        for (const run of runs(top)) {
          const line = run.map((i) => `${x(opts.times[i] ?? 0).toFixed(1)},${y(top[i] ?? 0).toFixed(1)}`);
          const base = [...run].reverse().map((i) => `${x(opts.times[i] ?? 0).toFixed(1)},${y(bottom[i] ?? 0).toFixed(1)}`);
          root.append(svgEl("path", { d: `M${line.join("L")}L${base.join("L")}Z`, class: `area c-${s.color}${opts.stacked ? " stacked" : ""}` }));
          root.append(svgEl("path", { d: `M${line.join("L")}`, class: `line c-${s.color}`, fill: "none" }));
        }
      });
      const cross = svgEl("line", { y1: PAD.top, y2: PAD.top + ih, class: "cross", visibility: "hidden" });
      root.append(cross);
      const marks = opts.series.map((s) => {
        const m = svgEl("circle", { r: 4.5, class: `mark c-${s.color}`, visibility: "hidden" });
        root.append(m);
        return m;
      });
      const tip = el("div", { class: "tip", hidden: true });
      const hit = svgEl("rect", { x: PAD.left, y: PAD.top, width: iw, height: ih, class: "hit", tabindex: 0, "aria-label": "Chart: hover or use the arrow keys to read values" });
      root.append(hit);
      let index = n - 1;
      const show = (i) => {
        index = Math.max(0, Math.min(n - 1, i));
        const t = opts.times[index] ?? 0;
        const cx = x(t);
        cross.setAttribute("x1", String(cx));
        cross.setAttribute("x2", String(cx));
        cross.setAttribute("visibility", "visible");
        let total = 0;
        const rows = [];
        opts.series.forEach((s, si) => {
          const v = s.values[index];
          const top = tops[si]?.[index];
          const m = marks[si];
          if (m && top !== null && top !== void 0 && v !== null && v !== void 0) {
            m.setAttribute("cx", String(cx));
            m.setAttribute("cy", String(y(top)));
            m.setAttribute("visibility", "visible");
          } else m?.setAttribute("visibility", "hidden");
          total += v ?? 0;
          rows.push(el("div", { class: "tip-row" }, swatch(s.color), el("span", { class: "tip-name" }, s.name), el("strong", {}, v === null || v === void 0 ? "no data" : fmt(v))));
        });
        rows.reverse();
        replace(
          tip,
          el("div", { class: "tip-time" }, fullTime(t, span)),
          ...rows,
          opts.stacked && opts.series.length > 1 ? el("div", { class: "tip-row tip-total" }, el("span", { class: "tip-name" }, opts.totalLabel ?? "Total"), el("strong", {}, fmt(total))) : null
        );
        tip.hidden = false;
        const left = cx + 14;
        tip.style.left = `${left + 190 > W ? cx - 14 - 190 : left}px`;
        tip.style.top = `${PAD.top}px`;
      };
      const hide = () => {
        tip.hidden = true;
        cross.setAttribute("visibility", "hidden");
        for (const m of marks) m.setAttribute("visibility", "hidden");
      };
      hit.addEventListener("mousemove", (event) => {
        const box = hit.getBoundingClientRect?.();
        const px = event.clientX - (box?.left ?? 0);
        const t = t0 + px / iw * span;
        show(nearest(opts.times, t));
      });
      hit.addEventListener("mouseleave", hide);
      hit.addEventListener("focus", () => show(index));
      hit.addEventListener("blur", hide);
      hit.addEventListener("keydown", (event) => {
        const key = event.key;
        if (key === "ArrowLeft" || key === "ArrowRight") {
          event.preventDefault();
          show(index + (key === "ArrowLeft" ? -1 : 1) * Math.max(1, Math.round(n / 48)));
        }
      });
      return el("div", { class: "tchart-frame" }, root, tip);
    });
    return host;
  }
  function lastValue(values) {
    for (let i = values.length - 1; i >= 0; i--) if (values[i] !== null && values[i] !== void 0) return values[i] ?? null;
    return null;
  }
  function runs(values) {
    const out = [];
    let current = [];
    values.forEach((v, i) => {
      if (v === null || v === void 0) {
        if (current.length) out.push(current);
        current = [];
      } else current.push(i);
    });
    if (current.length) out.push(current);
    return out.filter((r) => r.length > 0);
  }
  function nearest(times, t) {
    let best = 0;
    let gap = Infinity;
    times.forEach((time2, i) => {
      const d = Math.abs(time2 - t);
      if (d < gap) {
        gap = d;
        best = i;
      }
    });
    return best;
  }
  function fromPrometheus(chart) {
    const all = /* @__PURE__ */ new Set();
    for (const s of chart.series) for (const p of s.points) all.add(p.t);
    const times = [...all].sort((a, b) => a - b);
    const index = new Map(times.map((t, i) => [t, i]));
    const series = chart.series.slice(0, 8).map((s, si) => {
      const values = new Array(times.length).fill(null);
      for (const p of s.points) {
        const i = index.get(p.t);
        if (i !== void 0 && Number.isFinite(p.v)) values[i] = p.v;
      }
      return { name: s.name || chart.label, color: si, values };
    });
    return { times: times.map((t) => t * 1e3), series };
  }
  function sparkline(values, color, width = 120, height = 30) {
    const root = svgEl("svg", { width, height, viewBox: `0 0 ${width} ${height}`, class: "spark", "aria-hidden": "true", preserveAspectRatio: "none" });
    if (values.length < 2) return root;
    const max = Math.max(...values, 1e-9);
    const pts = values.map((v, i) => `${(i / (values.length - 1) * width).toFixed(1)},${(height - 2 - v / max * (height - 4)).toFixed(1)}`);
    root.append(svgEl("path", { d: `M0,${height}L${pts.join("L")}L${width},${height}Z`, class: `area c-${color}` }));
    root.append(svgEl("path", { d: `M${pts.join("L")}`, class: `line c-${color}`, fill: "none" }));
    return root;
  }
  function treemapChart(items, height = 320) {
    const host = el("div", { class: "treemap" });
    host.style.height = `${height}px`;
    return responsive(host, (width) => {
      const tiles2 = treemap(items, (i) => i.value, { x: 0, y: 0, w: width, h: height });
      const frame = el("div", { class: "treemap-frame" });
      frame.style.height = `${height}px`;
      for (const tile of tiles2) frame.append(tileNode(tile));
      return frame;
    });
  }
  function tileNode(tile) {
    const big = tile.w > 70 && tile.h > 34;
    const node = el(
      "div",
      { class: `tile c-${tile.item.color}${tile.item.tone && tile.item.tone !== "ok" ? ` tile-${tile.item.tone}` : ""}`, title: tile.item.tip },
      big ? el("span", { class: "tile-label" }, tile.item.label) : null,
      big && tile.h > 50 ? el("span", { class: "tile-sub" }, tile.item.sub) : null
    );
    node.style.left = `${tile.x + 1}px`;
    node.style.top = `${tile.y + 1}px`;
    node.style.width = `${Math.max(0, tile.w - 2)}px`;
    node.style.height = `${Math.max(0, tile.h - 2)}px`;
    if (tile.item.onPick) clickable(node, tile.item.onPick, tile.item.tip);
    return node;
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
  function every(ms, body, onError) {
    let stopped = false;
    let busy = false;
    const tick = async () => {
      if (stopped || busy) return;
      busy = true;
      try {
        await body();
      } catch (err) {
        onError(err);
      } finally {
        busy = false;
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), ms);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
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
  async function remembered(key, fallback) {
    try {
      const value = await k8sdockside.storage?.get(key);
      return typeof value === "string" && value ? value : fallback;
    } catch {
      return fallback;
    }
  }
  function remember(key, value) {
    try {
      void k8sdockside.storage?.set(key, value);
    } catch {
    }
  }

  // src/ui/widgets.ts
  function backendRef(b) {
    if (b.tbc) return { kind: BACKEND_CONFIGS, namespace: b.tbc.metadata.namespace ?? "", name: b.tbc.metadata.name };
    if (b.tbe) return { kind: BACKENDS, namespace: b.tbe.metadata.namespace ?? "", name: b.tbe.metadata.name };
    return null;
  }
  function volumeRef(v, inv) {
    if (v.claim) return { kind: PVCS, namespace: v.claim.namespace, name: v.claim.name };
    return { kind: VOLUMES, namespace: inv.orchestrator?.namespace ?? "trident", name: v.name };
  }
  function verdict(inv, problems) {
    const errors = problems.filter((p) => p.tone === "error").length;
    const warns = problems.filter((p) => p.tone === "warn").length;
    const online = inv.backends.filter((b) => b.tone === "ok" || b.tone === "info").length;
    const base = `${plural(inv.volumes.length, "volume")} on ${plural(inv.backends.length, "backend")}, ${online} of them serving.`;
    if (errors > 0) return { word: "Degraded", tone: "error", sentence: `${plural(errors, "problem")} need${errors === 1 ? "s" : ""} you now. ${base}` };
    if (warns > 0) return { word: "Needs attention", tone: "warn", sentence: `${plural(warns, "thing")} to look at. ${base}` };
    return { word: "Healthy", tone: "ok", sentence: `Every backend is online and every volume is where Trident expects it. ${base}` };
  }
  var TONE_ICON = { error: "alert", warn: "alert", info: "info", ok: "check", "": "info" };
  function attention(problems, limit = 12) {
    if (problems.length === 0) {
      return card("Needs attention", "", [el("div", { class: "all-clear" }, icon("check"), el("span", {}, "Nothing needs you. Every backend is reachable, every volume is accounted for, and every node is clean."))], { icon: "shield" });
    }
    const list = el("ul", { class: "issues" });
    for (const issue of problems.slice(0, limit)) {
      const row = el("li", { class: `issue t-${issue.tone || "none"}` }, icon(TONE_ICON[issue.tone] ?? "info"), el("span", { class: "issue-title" }, issue.title), el("span", { class: "issue-detail" }, issue.detail));
      if (issue.ref) {
        const ref = issue.ref;
        clickable(row, () => void k8sdockside.open(ref), issue.title);
      }
      list.append(row);
    }
    const note = problems.length > limit ? `The worst ${limit} of ${problems.length}. Each row opens the object.` : "Worst first. Each row opens the object.";
    return card("Needs attention", note, [list], { icon: "alert" });
  }
  var RANGES = [
    { value: "60", label: "1h" },
    { value: "360", label: "6h" },
    { value: "1440", label: "24h" },
    { value: "10080", label: "7d" }
  ];
  async function metricsCard(tridentNamespace = () => "trident") {
    const body = el("div", {});
    let range = await remembered("metrics-range", "360");
    const draw = async () => {
      let panel;
      try {
        panel = await k8sdockside.charts({ minutes: Number(range) });
      } catch (err) {
        replace(body, nothing(err instanceof Error ? err.message : String(err), "alert"));
        return;
      }
      if (!panel.source.available) {
        replace(
          body,
          nothing(
            panel.source.error ? `Could not look for a Prometheus: ${panel.source.error}` : "No Prometheus found in this cluster. Everything above is worked out from Trident’s own objects; with a Prometheus scraping Trident’s metrics port (8001) these charts fill in.",
            "chart"
          )
        );
        return;
      }
      if (panel.charts.length && panel.charts.every((c) => !c.error && c.series.length === 0)) {
        replace(body, await notScraped(tridentNamespace(), panel.source.describe, draw));
        return;
      }
      const grid = el("div", { class: "metrics" });
      for (const chart of panel.charts) {
        const fmt = formatter(chart.unit);
        const data = fromPrometheus(chart);
        const latest = data.series.map((s) => {
          for (let i = s.values.length - 1; i >= 0; i--) if (s.values[i] !== null) return s.values[i] ?? 0;
          return 0;
        });
        const additive = chart.unit !== "seconds" && chart.unit !== "percent";
        const total = additive ? latest.reduce((a, b) => a + b, 0) : Math.max(0, ...latest);
        grid.append(
          el(
            "div",
            { class: "metric" },
            el("div", { class: "metric-head" }, el("span", { class: "metric-title" }, chart.label), data.series.length > 0 ? el("span", { class: "metric-now", title: additive ? "Latest, all series together" : "Latest, the highest series" }, additive ? fmt(total) : `max ${fmt(total)}`) : null),
            chart.description ? el("p", { class: "metric-desc" }, chart.description) : null,
            timeChart({
              times: data.times,
              series: data.series,
              unit: chart.unit,
              height: 150,
              empty: chart.error || "Prometheus has no samples for this yet. Is it scraping Trident?"
            })
          )
        );
      }
      replace(body, grid, el("p", { class: "foot" }, icon("chart"), `From ${panel.source.describe}, over the last ${RANGES.find((r) => r.value === range)?.label ?? range}.`));
    };
    const control = segmented(
      RANGES.map((r) => ({ value: r.value, label: r.label })),
      range,
      (value) => {
        range = value;
        remember("metrics-range", value);
        void draw();
      },
      "Time range"
    );
    await draw();
    return { node: card("Live metrics", "Straight from Trident’s Prometheus endpoint: what it has provisioned, how its operations perform, and whether any fail.", [body], { actions: [control], icon: "chart" }), refresh: draw };
  }
  function footer(ctx) {
    const links = ctx.plugin?.links ?? [];
    if (links.length === 0) return null;
    const foot = el("div", { class: "foot" });
    for (const link of links) {
      const b = el("button", { type: "button", class: "link-btn" }, link.label);
      b.addEventListener("click", () => void k8sdockside.openUrl(link.url));
      foot.append(b);
    }
    return foot;
  }
  var SERVICE_MONITORS = "crd:servicemonitors.monitoring.coreos.com";
  var PROMETHEUSES = "crd:prometheuses.monitoring.coreos.com";
  var TRIDENT_SERVICE_LABEL = "controller.csi.trident.netapp.io";
  function serviceMonitorFor(tridentNs, prom) {
    const labels = prom?.spec?.serviceMonitorSelector?.matchLabels ?? {};
    const anyNamespace = !!prom?.spec?.serviceMonitorNamespaceSelector;
    const namespace = anyNamespace || !prom ? tridentNs : prom.metadata.namespace ?? tridentNs;
    return {
      namespace,
      object: {
        apiVersion: "monitoring.coreos.com/v1",
        kind: "ServiceMonitor",
        metadata: { name: "trident-metrics", namespace, labels: { "app.kubernetes.io/name": "trident", ...labels } },
        spec: {
          selector: { matchLabels: { app: TRIDENT_SERVICE_LABEL } },
          namespaceSelector: { matchNames: [tridentNs] },
          endpoints: [{ port: "metrics", interval: "30s" }]
        }
      }
    };
  }
  async function notScraped(tridentNs, where, redraw) {
    const [monitors, proms] = await Promise.all([maybeList({ kind: SERVICE_MONITORS }), maybeList({ kind: PROMETHEUSES })]);
    const existing = monitors.find((m) => m.spec?.selector?.matchLabels?.app === TRIDENT_SERVICE_LABEL);
    const operator = proms.length > 0;
    const prom = proms[0];
    const plan = serviceMonitorFor(tridentNs, prom);
    const yaml = toYaml(plan.object);
    const note = el("p", { class: "refresh-failure" });
    const parts = [
      el("p", { class: "note" }, `${where} answers, but has no samples from Trident: nothing tells it to scrape Trident’s metrics port. Trident serves them on the “metrics” port of its trident-csi Service in ${tridentNs}.`)
    ];
    if (existing) {
      parts.push(el("p", { class: "note" }, `A ServiceMonitor for Trident exists (${existing.metadata.namespace}/${existing.metadata.name}), so Prometheus either has not picked it up yet — give it a minute — or its serviceMonitorSelector does not match the monitor’s labels.`));
    } else if (operator) {
      const add = el("button", { type: "button", class: "btn btn-primary" }, "Add the ServiceMonitor");
      add.addEventListener("click", () => {
        note.textContent = "";
        k8sdockside.create({ kind: SERVICE_MONITORS, namespace: plan.namespace, object: plan.object }).then(
          () => {
            note.textContent = "Added. Prometheus reloads its targets within a minute or two; the charts fill in after its next scrapes.";
            setTimeout(() => void redraw(), 9e4);
          },
          (err) => {
            const message = err instanceof Error ? err.message : String(err);
            if (!/declined/.test(message)) note.textContent = message;
          }
        );
      });
      parts.push(
        el("p", { class: "note" }, `This cluster runs the Prometheus Operator${prom ? ` (${prom.metadata.namespace}/${prom.metadata.name})` : ""}, so a ServiceMonitor is the way. This one carries the labels that Prometheus selects on:`),
        el("pre", { class: "cmd" }, yaml),
        el("div", { class: "hero-meta" }, add),
        note
      );
    } else {
      parts.push(
        el("p", { class: "note" }, "There is no Prometheus Operator here, so add a scrape job to the Prometheus configuration:"),
        el("pre", { class: "cmd" }, `- job_name: trident
  kubernetes_sd_configs:
    - role: endpoints
      namespaces: { names: [${tridentNs}] }
  relabel_configs:
    - source_labels: [__meta_kubernetes_service_label_app, __meta_kubernetes_endpoint_port_name]
      regex: ${TRIDENT_SERVICE_LABEL.replace(/\./g, "\\.")};metrics
      action: keep`)
      );
    }
    return el("div", { class: "not-scraped" }, ...parts);
  }
  function toYaml(value, indent = "") {
    if (Array.isArray(value)) return value.map((v) => typeof v === "object" && v ? `${indent}- ${toYaml(v, `${indent}  `).trimStart()}` : `${indent}- ${String(v)}`).join("\n");
    if (value && typeof value === "object") {
      return Object.entries(value).map(([k, v]) => v && typeof v === "object" ? `${indent}${k}:
${toYaml(v, `${indent}  `)}` : `${indent}${k}: ${String(v)}`).join("\n");
    }
    return `${indent}${String(value)}`;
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
  function workloadsOf(volumes) {
    const map = /* @__PURE__ */ new Map();
    for (const v of volumes) {
      if (!v.claim) continue;
      const w = map.get(v.claim.namespace) ?? { namespace: v.claim.namespace, volumes: 0, bytes: 0 };
      w.volumes++;
      w.bytes += v.bytes;
      map.set(v.claim.namespace, w);
    }
    return [...map.values()];
  }
  var RESTORE_KINDS = {
    SnapshotRestore: P_SNAPSHOT_RESTORES,
    BackupRestore: P_BACKUP_RESTORES,
    SnapshotInplaceRestore: P_SNAPSHOT_INPLACE,
    BackupInplaceRestore: P_BACKUP_INPLACE
  };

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

  // src/pages/overview.ts
  var REFRESH = 15e3;
  start("page", async (ctx) => {
    replace(byId("head"), heading("NetApp Trident", `Storage orchestration in ${ctx.contextName}`));
    const body = byId("body");
    const failure = el("p", { class: "refresh-failure" });
    let tridentNs = "trident";
    const metrics = await metricsCard(() => tridentNs);
    let ticks = 0;
    const stop = every(
      REFRESH,
      async () => {
        const lists = await loadLists();
        failure.textContent = "";
        document.getElementById("first")?.remove();
        const inv = inventory(lists);
        if (inv.orchestrator?.namespace) tridentNs = inv.orchestrator.namespace;
        if (!inv.orchestrator && inv.backends.length === 0 && inv.volumes.length === 0) {
          replace(body, failure, await notInstalled(ctx));
          return;
        }
        const protect = await loadProtect();
        const shield = protect.served ? protectionCard(protectView(protect, workloadsOf(inv.volumes))) : null;
        replace(body, failure, ...dashboard(inv), shield, metrics.node, attention(issues(inv)), footer(ctx));
        if (++ticks % 4 === 0) void metrics.refresh();
      },
      (err) => {
        failure.textContent = err instanceof Error ? err.message : String(err);
      }
    );
    addEventListener("pagehide", stop);
  });
  function dashboard(inv) {
    const problems = issues(inv);
    return [hero(inv, problems), tiles(inv), growthAndSplit(inv), mix(inv), capacityMap(inv)];
  }
  function hero(inv, problems) {
    const orc = inv.orchestrator;
    const v = verdict(inv, problems);
    const main = el(
      "div",
      { class: `hero-main t-${v.tone}` },
      el("div", { class: "hero-verdict" }, el("span", { class: `hero-word tone-${v.tone}` }, v.word), orc ? pill(orc.status, orc.tone, "What the operator reports") : null),
      el("p", { class: "hero-sentence" }, v.sentence),
      el(
        "div",
        { class: "hero-meta" },
        orc?.version ? pill(`Trident ${orc.version}`, "info") : null,
        orc?.namespace ? pill(`namespace ${orc.namespace}`, "") : null,
        orc ? pill(orc.operator ? "operator-managed" : "installed without the operator", "") : null,
        orc && orc.logLevel !== "info" ? pill(`log level ${orc.logLevel}`, "warn") : null
      )
    );
    if (orc) {
      main.classList.add("pick");
      main.title = "Open the TridentOrchestrator";
      main.addEventListener("click", () => void k8sdockside.open({ kind: ORCHESTRATORS, namespace: "", name: orc.name }));
    }
    const serving = inv.backends.filter((b) => b.tone === "ok" || b.tone === "info").length;
    const backendPct = percent(serving, inv.backends.length);
    const cells = [
      gauge(backendPct, inv.backends.length === 0 ? "" : serving === inv.backends.length ? "ok" : serving === 0 ? "error" : "warn", inv.backends.length ? `${serving}/${inv.backends.length}` : "—", "backends serving"),
      gauge(
        orc ? percent(orc.controllerReady, orc.controllerTotal) : 0,
        !orc || orc.controllerTotal === 0 ? "" : orc.controllerReady === orc.controllerTotal ? "ok" : orc.controllerReady === 0 ? "error" : "warn",
        orc && orc.controllerTotal ? `${orc.controllerReady}/${orc.controllerTotal}` : "—",
        "controller ready"
      ),
      gauge(
        orc ? percent(orc.nodeReady, orc.nodeTotal) : 0,
        !orc || orc.nodeTotal === 0 ? "" : orc.nodeReady === orc.nodeTotal ? "ok" : "warn",
        orc && orc.nodeTotal ? `${orc.nodeReady}/${orc.nodeTotal}` : "—",
        "node pods ready"
      )
    ];
    return el("div", { class: "hero" }, main, ...cells.map((c) => el("div", { class: "hero-cell" }, c)));
  }
  function tiles(inv) {
    const recent = addedSince(inv.volumes, 30);
    const g = growth(inv.volumes, inv.backends, Date.now(), 40);
    const totals = g.times.map((_, i) => g.series.reduce((n, s) => n + (s.values[i] ?? 0), 0));
    const attached = inv.volumes.filter((v) => v.nodes.length > 0).length;
    const states = [
      { label: "online", value: inv.backends.filter((b) => b.tone === "ok").length, tone: "ok" },
      { label: "suspended", value: inv.backends.filter((b) => b.tone === "info").length, tone: "info" },
      { label: "pending", value: inv.backends.filter((b) => b.tone === "warn").length, tone: "warn" },
      { label: "failing", value: inv.backends.filter((b) => b.tone === "error").length, tone: "error" }
    ];
    const failing = states[3]?.value ?? 0;
    const defaultClass = inv.classes.find((c) => c.isDefault);
    const cleanNodes = inv.nodes.filter((n) => n.publicationState === "clean").length;
    return el(
      "div",
      { class: "stats" },
      stat({
        icon: "capacity",
        label: "Provisioned",
        value: size(inv.totalBytes),
        note: recent.count > 0 ? `+${size(recent.bytes)} in the last 30 days` : "nothing new in 30 days",
        color: 0,
        extra: totals.length > 1 ? sparkline(totals, 0) : null,
        onPick: () => void k8sdockside.openView("volumes")
      }),
      stat({
        icon: "volume",
        label: "Volumes",
        value: compact(inv.volumes.length),
        note: `${attached} attached · ${inv.volumes.length - attached} idle`,
        color: 1,
        extra: segments([
          { label: `${attached} attached to a node`, value: attached, color: 1 },
          { label: `${inv.volumes.length - attached} not attached`, value: inv.volumes.length - attached, tone: "" }
        ]),
        onPick: () => void k8sdockside.openView("volumes")
      }),
      stat({
        icon: "backend",
        label: "Backends",
        value: String(inv.backends.length),
        note: states.filter((s) => s.value > 0).map((s) => `${s.value} ${s.label}`).join(" · ") || "none configured",
        tone: failing > 0 ? "error" : "",
        color: 2,
        extra: segments(states.map((s) => ({ ...s, title: `${s.value} ${s.label}` }))),
        onPick: () => void k8sdockside.openView("backends")
      }),
      stat({
        icon: "snapshot",
        label: "Snapshots",
        value: compact(inv.snapshotCount),
        note: inv.snapshotBytes > 0 ? `${size(inv.snapshotBytes)} held` : `${inv.volumes.filter((v) => v.snapshots > 0).length} volumes with one`,
        color: 3,
        onPick: () => void k8sdockside.openView("volumes")
      }),
      stat({
        icon: "layers",
        label: "Storage classes",
        value: String(inv.classes.length),
        note: defaultClass ? `${defaultClass.name} is the default` : "none is the cluster default",
        color: 4,
        onPick: () => void k8sdockside.openView("topology")
      }),
      stat({
        icon: "node",
        label: "CSI nodes",
        value: String(inv.nodes.length),
        note: `${inv.publications} attachments · ${cleanNodes === inv.nodes.length ? "all clean" : `${inv.nodes.length - cleanNodes} not clean`}`,
        tone: cleanNodes < inv.nodes.length ? "warn" : "",
        color: 5,
        onPick: () => void k8sdockside.openView("nodes")
      })
    );
  }
  function growthAndSplit(inv) {
    const g = growth(inv.volumes, inv.backends);
    const chart = timeChart({
      times: g.times,
      series: g.series.map((s) => ({ name: s.name, color: s.color, values: s.values })),
      unit: "bytes",
      stacked: true,
      height: 230,
      totalLabel: "All backends",
      empty: "No volume has a creation time yet."
    });
    const growthCard = card("Provisioned capacity over time", "What exists today, stacked by backend in the order it was claimed. Volumes since deleted are not in it. Hover, or focus and use the arrow keys, to read a moment.", [chart], { icon: "chart" });
    const rows = inv.backends.filter((b) => b.volumes.length > 0 || b.tone !== "ok").sort((a, b) => b.bytes - a.bytes).map((b) => ({
      label: b.name,
      value: b.bytes,
      color: b.color,
      note: `${b.volumes.length} vol`,
      onPick: () => {
        const ref = backendRef(b);
        if (ref) void k8sdockside.open(ref);
      }
    }));
    const split = card(
      "Capacity by backend",
      "What Trident has provisioned on each. The colour of a backend is the same on every chart.",
      [rows.length ? barList(rows, size) : nothing("No backend has a volume yet.")],
      { icon: "backend" }
    );
    return el("div", { class: "grid grid-wide" }, growthCard, split);
  }
  function mix(inv) {
    const count = (key) => {
      const map = /* @__PURE__ */ new Map();
      for (const v of inv.volumes) map.set(key(v) || "unknown", (map.get(key(v) || "unknown") ?? 0) + 1);
      return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    };
    const protocols = count((v) => v.protocol);
    const modes = count((v) => v.accessMode);
    const protocolParts = protocols.map(([label, value], i) => ({ label, value, color: Math.min(i, 7) }));
    const modeParts = modes.map(([label, value], i) => ({ label: MODE_WORDS[label] ?? label, value, color: Math.min(i, 7) }));
    const byNs = /* @__PURE__ */ new Map();
    for (const v of inv.volumes) byNs.set(v.claim?.namespace ?? "(unclaimed)", (byNs.get(v.claim?.namespace ?? "(unclaimed)") ?? 0) + v.bytes);
    const ns = [...byNs.entries()].sort((a, b) => b[1] - a[1]);
    const top = ns.slice(0, 6).map(([label, value]) => ({ label, value, tone: "info" }));
    const rest = ns.slice(6).reduce((n, [, v]) => n + v, 0);
    if (rest > 0) top.push({ label: `${ns.length - 6} more namespaces`, value: rest, tone: "info" });
    return el(
      "div",
      { class: "grid grid-3" },
      card("Volumes by protocol", "What a node needs ready to mount them.", [inv.volumes.length ? donut(protocolParts, { centre: String(inv.volumes.length), unit: "volumes" }) : nothing("No volumes yet.")], { icon: "link" }),
      card("Volumes by access mode", "Single-node disks against shared filesystems.", [inv.volumes.length ? donut(modeParts, { centre: String(inv.volumes.length), unit: "volumes" }) : nothing("No volumes yet.")], { icon: "node" }),
      card("Top namespaces", "Who has claimed the most.", [top.length ? barList(top, size) : nothing("No claims yet.")], { icon: "layers" })
    );
  }
  var MODE_WORDS = { RWO: "ReadWriteOnce", RWX: "ReadWriteMany", ROX: "ReadOnlyMany", RWOP: "ReadWriteOncePod" };
  function capacityMap(inv) {
    const items = inv.volumes.map((v) => {
      const backend = inv.backends.find((b) => b.key === v.backendKey);
      const who = v.claim ? `${v.claim.namespace}/${v.claim.name}` : v.name;
      return {
        id: v.name,
        label: v.claim?.name ?? v.name,
        sub: `${size(v.bytes)} · ${v.protocol}`,
        value: v.bytes,
        color: backend?.color ?? 7,
        tone: v.tone,
        tip: `${who}
${size(v.bytes)} on ${v.backendName || "no backend"}${v.pool ? ` (${v.pool})` : ""}
${v.protocol} · ${v.accessMode}${v.nodes.length ? ` · on ${v.nodes.join(", ")}` : ""}`,
        onPick: () => void k8sdockside.open(volumeRef(v, inv))
      };
    });
    const legend = el(
      "div",
      { class: "chart-legend" },
      ...inv.backends.filter((b) => b.volumes.length > 0).map((b) => el("span", { style: "display:inline-flex;gap:6px;align-items:center" }, el("span", { class: `swatch c-${b.color}` }), `${b.name} · ${plural(b.volumes.length, "volume")}`))
    );
    return card(
      "Where the capacity is",
      "Every Trident volume as a tile, its area its size, coloured by backend. A red outline is a volume Trident cannot account for. Click one to open its claim.",
      [items.length ? treemapChart(items, 300) : nothing("No volumes yet."), items.length ? legend : null],
      { icon: "grid" }
    );
  }
  async function notInstalled(ctx) {
    let missing = "";
    try {
      const summary = await k8sdockside.summary();
      if (summary.checked) {
        const absent = summary.requirements.filter((r) => !r.served && !r.optional).map((r) => r.label);
        if (absent.length) missing = ` The cluster does not serve ${absent.join(", ")}.`;
      }
    } catch {
    }
    const install = el("button", { type: "button", class: "btn" }, "How to install Trident");
    install.addEventListener("click", () => void k8sdockside.openUrl("https://docs.netapp.com/us-en/trident/trident-install/kubernetes-deploy.html"));
    return card("Trident is not running in this cluster", `${ctx.contextName} has no TridentOrchestrator, no Trident controller and no Trident backends.${missing} The plugin fills in as soon as it has one.`, [el("div", { class: "foot" }, install)], {
      icon: "trident"
    });
  }
  function protectionCard(v) {
    const open = el("button", { type: "button", class: "btn btn-primary" }, v.apps.length ? "Open Protection" : "Set up protection");
    open.addEventListener("click", () => void k8sdockside.openView("protect"));
    const byNs = new Map(v.apps.flatMap((a) => a.namespaces.map((n) => [n, a])));
    const rows = v.workloads.slice().sort((a, b) => b.bytes - a.bytes).slice(0, 8).map((w) => {
      const app = byNs.get(w.namespace);
      return {
        label: w.namespace,
        value: w.bytes,
        tone: app ? app.tone || "ok" : "error",
        note: app ? `${app.name} · ${exposure(app.exposureMs)}` : "not protected"
      };
    });
    const covered = v.workloads.length ? Math.round(v.covered / v.workloads.length * 100) : 0;
    return card(
      "Protection",
      v.apps.length ? `${v.covered} of ${v.workloads.length} namespaces with Trident volumes are covered by Trident Protect. Each bar is a namespace’s volumes; red is unprotected, and the note says how old its newest recovery point is.` : "Trident Protect is installed, but nothing is protected yet.",
      [rows.length ? barList(rows, size) : nothing("No namespace holds a Trident volume yet."), el("div", { class: "faint", style: "margin-top:8px" }, `${covered}% covered`)],
      { icon: "shield", actions: [open] }
    );
  }
})();
