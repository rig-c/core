import { REQUIRED_READER_PINS } from './pins.ts';

const MAX_CHANNEL_TOLERANCE = 1;

export function buildHarnessHtml(setCount: number): string {
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>rigc sheet_readers</title></head>
<body>
<script src="/lib/pixi.min.js"></script>
<script src="/lib/phaser.js"></script>
<script>
(async () => {
  const SET_COUNT = ${setCount};
  const MAX_TOL = ${MAX_CHANNEL_TOLERANCE};
  try {
    const pixiVersion = typeof PIXI !== "undefined" && PIXI.VERSION ? String(PIXI.VERSION) : "missing";
    const phaserVersion = typeof Phaser !== "undefined" && Phaser.VERSION ? String(Phaser.VERSION) : "missing";
    const setReports = [];

    for (let s = 0; s < SET_COUNT; s++) {
      const base = "/sets/" + s;
      const manifest = await (await fetch(base + "/sheet-manifest.json")).json();
      const refLight = new Uint8Array(await (await fetch(base + "/ref-light.bin")).arrayBuffer());
      const refDark = new Uint8Array(await (await fetch(base + "/ref-dark.bin")).arrayBuffer());
      const W = manifest.sourceSize.w;
      const H = manifest.sourceSize.h;
      const frameBytes = W * H * 4;

      function compareRgba(got, refSlice) {
        let maxD = 0;
        let diffPx = 0;
        for (let i = 0; i < frameBytes; i += 4) {
          const d0 = Math.abs(got[i] - refSlice[i]);
          const d1 = Math.abs(got[i + 1] - refSlice[i + 1]);
          const d2 = Math.abs(got[i + 2] - refSlice[i + 2]);
          const d3 = Math.abs(got[i + 3] - refSlice[i + 3]);
          const dm = Math.max(d0, d1, d2, d3);
          if (dm > 0) diffPx++;
          if (dm > maxD) maxD = dm;
        }
        return { maxD, diffPx };
      }

      // =====================================================================
      // 1. PixiJS 8.22.0 reader check (PIXI.Assets.load -> PIXI.Spritesheet)
      // =====================================================================
      const pixiFaults = [];
      if (pixiVersion !== "${REQUIRED_READER_PINS['pixi.js']}") {
        pixiFaults.push("PIXI.VERSION is " + JSON.stringify(pixiVersion) + ", required \\"${REQUIRED_READER_PINS['pixi.js']}\\"");
      }
      const rootSheet = await PIXI.Assets.load(base + "/" + manifest.pages[0].table);
      const linkedSheets = Array.isArray(rootSheet.linkedSheets) ? rootSheet.linkedSheets : [];
      const allSheets = [rootSheet, ...linkedSheets];
      const relatedMultiPacks = (rootSheet.data && rootSheet.data.meta && Array.isArray(rootSheet.data.meta.related_multi_packs))
        ? rootSheet.data.meta.related_multi_packs
        : [];

      let pixiMultipageHeld = true;
      if (allSheets.length !== manifest.pages.length) {
        pixiMultipageHeld = false;
        pixiFaults.push("PixiJS loaded " + allSheets.length + " sheet page(s), expected " + manifest.pages.length);
      }
      if (manifest.pages.length > 1) {
        const expectedRelated = manifest.pages.slice(1).map((p) => p.table);
        if (JSON.stringify(relatedMultiPacks) !== JSON.stringify(expectedRelated)) {
          pixiMultipageHeld = false;
          pixiFaults.push("PixiJS root meta.related_multi_packs is " + JSON.stringify(relatedMultiPacks) + ", expected " + JSON.stringify(expectedRelated));
        }
      } else if (relatedMultiPacks.length !== 0) {
        pixiMultipageHeld = false;
        pixiFaults.push("PixiJS single-page sheet unexpectedly has related_multi_packs " + JSON.stringify(relatedMultiPacks));
      }

      // Check per-page texture counts and animations[manifest.namespace] chronological order
      let pixiTotalTextures = 0;
      let pixiChronoHeld = true;
      const pixiTexByKey = new Map();
      const pixiPageByKey = new Map();
      let pixiAlphaMode = "unknown";

      for (let p = 0; p < allSheets.length; p++) {
        const sh = allSheets[p];
        const mp = manifest.pages[p];
        const keys = Object.keys(sh.textures || {});
        pixiTotalTextures += keys.length;
        if (mp && JSON.stringify(keys) !== JSON.stringify(mp.frames)) {
          pixiMultipageHeld = false;
          pixiFaults.push("PixiJS page " + p + " (" + mp.table + ") has keys " + JSON.stringify(keys) + ", expected " + JSON.stringify(mp.frames));
        }
        const expectedPageKeys = manifest.frames.filter((f) => f.page === p).map((f) => f.key);
        const animSeq = (sh.animations && sh.animations[manifest.namespace]) || [];
        if (animSeq.length !== expectedPageKeys.length) {
          pixiChronoHeld = false;
          pixiFaults.push("PixiJS page " + p + " animations[" + JSON.stringify(manifest.namespace) + "] has length " + animSeq.length + ", expected " + expectedPageKeys.length);
        } else {
          for (let k = 0; k < expectedPageKeys.length; k++) {
            const wantKey = expectedPageKeys[k];
            if (animSeq[k] !== sh.textures[wantKey]) {
              pixiChronoHeld = false;
              pixiFaults.push("PixiJS page " + p + " animations[" + JSON.stringify(manifest.namespace) + "][" + k + "] does not match texture " + JSON.stringify(wantKey));
              break;
            }
          }
        }
        for (const k of keys) {
          if (pixiTexByKey.has(k)) {
            pixiMultipageHeld = false;
            pixiFaults.push("PixiJS duplicate frame key " + JSON.stringify(k) + " across pages " + pixiPageByKey.get(k) + " and " + p);
          }
          const t = sh.textures[k];
          if (t && t.source && t.source.alphaMode) {
            pixiAlphaMode = String(t.source.alphaMode);
          }
          pixiTexByKey.set(k, t);
          pixiPageByKey.set(k, p);
        }
      }

      if (pixiTotalTextures !== manifest.frames.length) {
        pixiMultipageHeld = false;
        pixiFaults.push("PixiJS total textures across pages is " + pixiTotalTextures + ", expected " + manifest.frames.length);
      }

      // Render setup in PixiJS
      const pixiRenderer = await PIXI.autoDetectRenderer({
        width: W,
        height: H,
        backgroundColor: 0xe8e8e8,
        backgroundAlpha: 1,
        antialias: false,
        preserveDrawingBuffer: true,
      });
      const pixiStage = new PIXI.Container();
      const fullFrameRect = new PIXI.Rectangle(0, 0, W, H);

      function renderPixiSprite(sprite, bgColor) {
        pixiStage.removeChildren();
        pixiStage.addChild(sprite);
        const extracted = pixiRenderer.extract.pixels({
          target: pixiStage,
          frame: fullFrameRect,
          clearColor: bgColor,
        });
        return extracted.pixels;
      }

      let pixiTrimmedCount = 0;
      let pixiEmptyCount = 0;
      let pixiMaxPivotDrift = 0;
      let pixiLightMaxDelta = 0;
      let pixiLightDiffPixels = 0;
      let pixiDarkMaxDelta = 0;
      let pixiDarkDiffPixels = 0;
      let prevTime = -Infinity;

      for (let i = 0; i < manifest.frames.length; i++) {
        const mf = manifest.frames[i];
        if (mf.index !== i || mf.time < prevTime) {
          pixiChronoHeld = false;
          pixiFaults.push("manifest.frames[" + i + "] (" + mf.key + ") out of chronological order (index=" + mf.index + ", time=" + mf.time + ")");
        }
        prevTime = mf.time;

        const tex = pixiTexByKey.get(mf.key);
        const gotPage = pixiPageByKey.get(mf.key);
        if (!tex) {
          pixiMultipageHeld = false;
          pixiFaults.push("PixiJS missing texture for frame " + JSON.stringify(mf.key));
          continue;
        }
        if (gotPage !== mf.page) {
          pixiMultipageHeld = false;
          pixiFaults.push("PixiJS frame " + JSON.stringify(mf.key) + " loaded from page " + gotPage + ", expected " + mf.page);
        }

        // Check cut frame
        if (
          tex.frame.x !== mf.frame.x ||
          tex.frame.y !== mf.frame.y ||
          tex.frame.width !== mf.frame.w ||
          tex.frame.height !== mf.frame.h
        ) {
          pixiFaults.push(
            "PixiJS frame " + JSON.stringify(mf.key) + " cut rect is {" +
            tex.frame.x + "," + tex.frame.y + "," + tex.frame.width + "," + tex.frame.height +
            "}, expected " + JSON.stringify(mf.frame)
          );
        }

        // Check sourceSize (tex.orig)
        if (tex.orig.width !== mf.sourceSize.w || tex.orig.height !== mf.sourceSize.h) {
          pixiFaults.push(
            "PixiJS frame " + JSON.stringify(mf.key) + " orig size is " +
            tex.orig.width + "x" + tex.orig.height + ", expected " + mf.sourceSize.w + "x" + mf.sourceSize.h
          );
        }

        // Check trim / spriteSourceSize
        const isTrimmed =
          mf.empty ||
          mf.spriteSourceSize.x !== 0 ||
          mf.spriteSourceSize.y !== 0 ||
          mf.spriteSourceSize.w !== mf.sourceSize.w ||
          mf.spriteSourceSize.h !== mf.sourceSize.h;
        if (mf.empty) pixiEmptyCount++;
        if (isTrimmed) {
          pixiTrimmedCount++;
          if (
            !tex.trim ||
            tex.trim.x !== mf.spriteSourceSize.x ||
            tex.trim.y !== mf.spriteSourceSize.y ||
            tex.trim.width !== mf.spriteSourceSize.w ||
            tex.trim.height !== mf.spriteSourceSize.h
          ) {
            pixiFaults.push(
              "PixiJS trimmed frame " + JSON.stringify(mf.key) + " tex.trim is " +
              JSON.stringify(tex.trim) + ", expected " + JSON.stringify(mf.spriteSourceSize)
            );
          }
        } else if (tex.trim !== null && tex.trim !== undefined) {
          pixiFaults.push(
            "PixiJS untrimmed frame " + JSON.stringify(mf.key) + " unexpectedly set tex.trim=" + JSON.stringify(tex.trim)
          );
        }

        // Check defaultAnchor and PIXI.Sprite world (0, 0) alignment
        if (
          !tex.defaultAnchor ||
          Math.abs(tex.defaultAnchor.x - mf.anchor.x) > 1e-12 ||
          Math.abs(tex.defaultAnchor.y - mf.anchor.y) > 1e-12
        ) {
          pixiFaults.push(
            "PixiJS frame " + JSON.stringify(mf.key) + " defaultAnchor is " +
            JSON.stringify(tex.defaultAnchor) + ", expected " + JSON.stringify(mf.anchor)
          );
        }
        const sp = new PIXI.Sprite(tex);
        sp.position.set(manifest.pivot.canvasPx.x, manifest.pivot.canvasPx.y);
        const vb = sp.visualBounds;
        const driftX = Math.abs((sp.position.x + vb.minX) - mf.spriteSourceSize.x);
        const driftY = Math.abs((sp.position.y + vb.minY) - mf.spriteSourceSize.y);
        const driftW = Math.abs((vb.maxX - vb.minX) - mf.spriteSourceSize.w);
        const driftH = Math.abs((vb.maxY - vb.minY) - mf.spriteSourceSize.h);
        const frameDrift = Math.max(driftX, driftY, driftW, driftH);
        if (frameDrift > pixiMaxPivotDrift) pixiMaxPivotDrift = frameDrift;
        if (frameDrift > 1e-6) {
          pixiFaults.push(
            "PixiJS frame " + JSON.stringify(mf.key) + " world visualBounds drift is " + frameDrift + " px"
          );
        }

        // Check straight-alpha rendering over light [232,232,232,255] and dark [28,28,32,255]
        const refL = refLight.subarray(i * frameBytes, (i + 1) * frameBytes);
        const refD = refDark.subarray(i * frameBytes, (i + 1) * frameBytes);
        const cmpL = compareRgba(renderPixiSprite(sp, 0xe8e8e8), refL);
        const cmpD = compareRgba(renderPixiSprite(sp, 0x1c1c20), refD);
        if (cmpL.maxD > pixiLightMaxDelta) pixiLightMaxDelta = cmpL.maxD;
        pixiLightDiffPixels += cmpL.diffPx;
        if (cmpD.maxD > pixiDarkMaxDelta) pixiDarkMaxDelta = cmpD.maxD;
        pixiDarkDiffPixels += cmpD.diffPx;
        if (cmpL.maxD > MAX_TOL) {
          pixiFaults.push(
            "PixiJS frame " + JSON.stringify(mf.key) + " light-bg maxChannelDelta is " + cmpL.maxD + " (> " + MAX_TOL + ")"
          );
        }
        if (cmpD.maxD > MAX_TOL) {
          pixiFaults.push(
            "PixiJS frame " + JSON.stringify(mf.key) + " dark-bg maxChannelDelta is " + cmpD.maxD + " (> " + MAX_TOL + ")"
          );
        }
        sp.destroy();
      }
      pixiRenderer.destroy();

      // =====================================================================
      // 2. Phaser 3.90.0 reader check (JSONHash / addAtlasJSONHash + Canvas)
      // =====================================================================
      const phaserReport = await new Promise((resolvePhaser) => {
        const phaserFaults = [];
        if (phaserVersion !== "${REQUIRED_READER_PINS.phaser}") {
          phaserFaults.push("Phaser.VERSION is " + JSON.stringify(phaserVersion) + ", required \\"${REQUIRED_READER_PINS.phaser}\\"");
        }
        const packKey = "pack_" + s;
        let gameInstance = null;
        gameInstance = new Phaser.Game({
          type: Phaser.CANVAS,
          width: W,
          height: H,
          backgroundColor: "#e8e8e8",
          banner: false,
          audio: { noAudio: true },
          render: { roundPixels: false, antialias: false },
          scene: {
            preload() {
              if (manifest.pages.length === 1) {
                this.load.atlas(
                  packKey,
                  base + "/" + manifest.pages[0].image,
                  base + "/" + manifest.pages[0].table
                );
              } else {
                // Load root descriptor and each page JSON + image so addAtlasJSONHash
                // exercises Phaser's multi-source JSONHash array path via related_multi_packs.
                for (let p = 0; p < manifest.pages.length; p++) {
                  this.load.json(packKey + "_json_" + p, base + "/" + manifest.pages[p].table);
                  this.load.image(packKey + "_img_" + p, base + "/" + manifest.pages[p].image);
                }
              }
            },
            create() {
              try {
                let phMultipageHeld = true;
                if (manifest.pages.length > 1) {
                  const rootJson = this.cache.json.get(packKey + "_json_0");
                  const relPacks = (rootJson && rootJson.meta && Array.isArray(rootJson.meta.related_multi_packs))
                    ? rootJson.meta.related_multi_packs
                    : [];
                  const expectedRel = manifest.pages.slice(1).map((p) => p.table);
                  if (JSON.stringify(relPacks) !== JSON.stringify(expectedRel)) {
                    phMultipageHeld = false;
                    phaserFaults.push(
                      "Phaser root JSON meta.related_multi_packs is " + JSON.stringify(relPacks) + ", expected " + JSON.stringify(expectedRel)
                    );
                  }
                  const sources = [];
                  const datas = [];
                  for (let p = 0; p < manifest.pages.length; p++) {
                    const imgTex = this.textures.get(packKey + "_img_" + p);
                    sources.push(imgTex.getSourceImage());
                    datas.push(this.cache.json.get(packKey + "_json_" + p));
                  }
                  this.textures.addAtlasJSONHash(packKey, sources, datas);
                }

                const phTex = this.textures.get(packKey);
                if (!phTex || phTex.key === "__MISSING") {
                  phaserFaults.push("Phaser failed to register atlas texture " + JSON.stringify(packKey));
                }
                const sourcesCount = phTex && Array.isArray(phTex.source) ? phTex.source.length : 0;
                if (sourcesCount !== manifest.pages.length) {
                  phMultipageHeld = false;
                  phaserFaults.push("Phaser texture has " + sourcesCount + " source page(s), expected " + manifest.pages.length);
                }
                for (let p = 0; p < sourcesCount; p++) {
                  const src = phTex.source[p];
                  const mp = manifest.pages[p];
                  if (mp && (src.width !== mp.width || src.height !== mp.height)) {
                    phMultipageHeld = false;
                    phaserFaults.push(
                      "Phaser source[" + p + "] size is " + src.width + "x" + src.height + ", expected " + mp.width + "x" + mp.height
                    );
                  }
                }

                const frameNames = phTex.getFrameNames(false);
                if (frameNames.length !== manifest.frames.length) {
                  phMultipageHeld = false;
                  phaserFaults.push(
                    "Phaser texture has " + frameNames.length + " frame(s), expected " + manifest.frames.length
                  );
                }

                let phTrimmedCount = 0;
                let phEmptyCount = 0;
                let phMaxPivotDrift = 0;
                let phChronoHeld = true;
                let phLightMaxDelta = 0;
                let phLightDiffPixels = 0;
                let phDarkMaxDelta = 0;
                let phDarkDiffPixels = 0;

                const phSprite = this.add.sprite(
                  manifest.pivot.canvasPx.x,
                  manifest.pivot.canvasPx.y,
                  packKey,
                  manifest.frames[0].key
                );
                this.cameras.main.setRoundPixels(false);
                this.cameras.main.renderRoundPixels = false;
                const sysRenderer = this.sys.game.renderer;
                const ctx = this.sys.game.canvas.getContext("2d");
                let prevPhTime = -Infinity;

                for (let i = 0; i < manifest.frames.length; i++) {
                  const mf = manifest.frames[i];
                  if (mf.index !== i || mf.time < prevPhTime) {
                    phChronoHeld = false;
                    phaserFaults.push("Phaser playback step " + i + " (" + mf.key + ") out of chronological order");
                  }
                  prevPhTime = mf.time;

                  const phFrame = phTex.get(mf.key);
                  if (!phFrame || phFrame.name !== mf.key) {
                    phMultipageHeld = false;
                    phaserFaults.push("Phaser missing frame " + JSON.stringify(mf.key));
                    continue;
                  }
                  if (phFrame.sourceIndex !== mf.page) {
                    phMultipageHeld = false;
                    phaserFaults.push(
                      "Phaser frame " + JSON.stringify(mf.key) + " has sourceIndex=" + phFrame.sourceIndex + ", expected " + mf.page
                    );
                  }

                  // Check cut rectangle
                  if (
                    phFrame.cutX !== mf.frame.x ||
                    phFrame.cutY !== mf.frame.y ||
                    phFrame.cutWidth !== mf.frame.w ||
                    phFrame.cutHeight !== mf.frame.h
                  ) {
                    phaserFaults.push(
                      "Phaser frame " + JSON.stringify(mf.key) + " cut rect is {" +
                      phFrame.cutX + "," + phFrame.cutY + "," + phFrame.cutWidth + "," + phFrame.cutHeight +
                      "}, expected " + JSON.stringify(mf.frame)
                    );
                  }

                  // Check sourceSize (realWidth, realHeight)
                  if (phFrame.realWidth !== mf.sourceSize.w || phFrame.realHeight !== mf.sourceSize.h) {
                    phaserFaults.push(
                      "Phaser frame " + JSON.stringify(mf.key) + " realSize is " +
                      phFrame.realWidth + "x" + phFrame.realHeight + ", expected " + mf.sourceSize.w + "x" + mf.sourceSize.h
                    );
                  }

                  // Check trim & spriteSourceSize
                  const isTrimmed =
                    mf.empty ||
                    mf.spriteSourceSize.x !== 0 ||
                    mf.spriteSourceSize.y !== 0 ||
                    mf.spriteSourceSize.w !== mf.sourceSize.w ||
                    mf.spriteSourceSize.h !== mf.sourceSize.h;
                  if (mf.empty) phEmptyCount++;
                  if (isTrimmed) phTrimmedCount++;
                  if (Boolean(phFrame.trimmed) !== isTrimmed) {
                    phaserFaults.push(
                      "Phaser frame " + JSON.stringify(mf.key) + " trimmed=" + phFrame.trimmed + ", expected " + isTrimmed
                    );
                  }
                  if (
                    phFrame.x !== mf.spriteSourceSize.x ||
                    phFrame.y !== mf.spriteSourceSize.y ||
                    phFrame.width !== mf.spriteSourceSize.w ||
                    phFrame.height !== mf.spriteSourceSize.h
                  ) {
                    phaserFaults.push(
                      "Phaser frame " + JSON.stringify(mf.key) + " trim box is {" +
                      phFrame.x + "," + phFrame.y + "," + phFrame.width + "," + phFrame.height +
                      "}, expected " + JSON.stringify(mf.spriteSourceSize)
                    );
                  }

                  // Step sprite to frame (with updateSize=true, updateOrigin=true)
                  phSprite.setFrame(mf.key, true, true);
                  if (
                    !phFrame.customPivot ||
                    Math.abs(phFrame.pivotX - mf.anchor.x) > 1e-12 ||
                    Math.abs(phFrame.pivotY - mf.anchor.y) > 1e-12 ||
                    Math.abs(phSprite.originX - mf.anchor.x) > 1e-12 ||
                    Math.abs(phSprite.originY - mf.anchor.y) > 1e-12
                  ) {
                    phaserFaults.push(
                      "Phaser frame " + JSON.stringify(mf.key) + " pivot/origin is (" +
                      phSprite.originX + "," + phSprite.originY + "), expected (" + mf.anchor.x + "," + mf.anchor.y + ")"
                    );
                  }

                  const drawLeft = phSprite.x - phSprite.displayOriginX + phFrame.x;
                  const drawTop = phSprite.y - phSprite.displayOriginY + phFrame.y;
                  const driftX = Math.abs(drawLeft - mf.spriteSourceSize.x);
                  const driftY = Math.abs(drawTop - mf.spriteSourceSize.y);
                  const frameDrift = Math.max(driftX, driftY);
                  if (frameDrift > phMaxPivotDrift) phMaxPivotDrift = frameDrift;
                  if (frameDrift > 1e-6) {
                    phaserFaults.push(
                      "Phaser frame " + JSON.stringify(mf.key) + " origin placement drift is " + frameDrift + " px"
                    );
                  }

                  // Render over light [232,232,232,255] and dark [28,28,32,255]
                  const refL = refLight.subarray(i * frameBytes, (i + 1) * frameBytes);
                  const refD = refDark.subarray(i * frameBytes, (i + 1) * frameBytes);

                  this.cameras.main.setBackgroundColor(0xe8e8e8);
                  sysRenderer.preRender();
                  this.sys.displayList.depthSort();
                  this.cameras.main.matrix.loadIdentity();
                  sysRenderer.render(this, this.sys.displayList.list, this.cameras.main);
                  sysRenderer.postRender();
                  const gotL = ctx.getImageData(0, 0, W, H).data;
                  const cmpL = compareRgba(gotL, refL);
                  if (cmpL.maxD > phLightMaxDelta) phLightMaxDelta = cmpL.maxD;
                  phLightDiffPixels += cmpL.diffPx;
                  if (cmpL.maxD > MAX_TOL) {
                    phaserFaults.push(
                      "Phaser frame " + JSON.stringify(mf.key) + " light-bg maxChannelDelta is " + cmpL.maxD + " (> " + MAX_TOL + ")"
                    );
                  }

                  this.cameras.main.setBackgroundColor(0x1c1c20);
                  sysRenderer.preRender();
                  sysRenderer.render(this, this.sys.displayList.list, this.cameras.main);
                  sysRenderer.postRender();
                  const gotD = ctx.getImageData(0, 0, W, H).data;
                  const cmpD = compareRgba(gotD, refD);
                  if (cmpD.maxD > phDarkMaxDelta) phDarkMaxDelta = cmpD.maxD;
                  phDarkDiffPixels += cmpD.diffPx;
                  if (cmpD.maxD > MAX_TOL) {
                    phaserFaults.push(
                      "Phaser frame " + JSON.stringify(mf.key) + " dark-bg maxChannelDelta is " + cmpD.maxD + " (> " + MAX_TOL + ")"
                    );
                  }
                }

                const result = {
                  version: phaserVersion,
                  textureSourcesCount: sourcesCount,
                  totalFramesLoaded: frameNames.length,
                  trimmedFramesCount: phTrimmedCount,
                  emptyFramesCount: phEmptyCount,
                  maxPivotDriftPx: phMaxPivotDrift,
                  chronologicalOrderHeld: phChronoHeld,
                  multipageMembershipHeld: phMultipageHeld,
                  lightBgMaxChannelDelta: phLightMaxDelta,
                  lightBgDiffPixels: phLightDiffPixels,
                  darkBgMaxChannelDelta: phDarkMaxDelta,
                  darkBgDiffPixels: phDarkDiffPixels,
                  faults: phaserFaults,
                };
                setTimeout(() => {
                  try { gameInstance.destroy(true); } catch {}
                  resolvePhaser(result);
                }, 0);
              } catch (innerErr) {
                phaserFaults.push(String(innerErr && innerErr.stack || innerErr));
                resolvePhaser({
                  version: phaserVersion,
                  textureSourcesCount: 0,
                  totalFramesLoaded: 0,
                  trimmedFramesCount: 0,
                  emptyFramesCount: 0,
                  maxPivotDriftPx: Infinity,
                  chronologicalOrderHeld: false,
                  multipageMembershipHeld: false,
                  lightBgMaxChannelDelta: 255,
                  lightBgDiffPixels: -1,
                  darkBgMaxChannelDelta: 255,
                  darkBgDiffPixels: -1,
                  faults: phaserFaults,
                });
              }
            }
          }
        });
      });

      setReports.push({
        setIndex: s,
        namespace: manifest.namespace,
        pagesCount: manifest.pages.length,
        framesCount: manifest.frames.length,
        pixi: {
          version: pixiVersion,
          alphaMode: pixiAlphaMode,
          linkedSheetsCount: linkedSheets.length,
          relatedMultiPacks,
          totalTexturesLoaded: pixiTotalTextures,
          trimmedFramesCount: pixiTrimmedCount,
          emptyFramesCount: pixiEmptyCount,
          maxPivotDriftPx: pixiMaxPivotDrift,
          chronologicalOrderHeld: pixiChronoHeld,
          multipageMembershipHeld: pixiMultipageHeld,
          lightBgMaxChannelDelta: pixiLightMaxDelta,
          lightBgDiffPixels: pixiLightDiffPixels,
          darkBgMaxChannelDelta: pixiDarkMaxDelta,
          darkBgDiffPixels: pixiDarkDiffPixels,
          faults: pixiFaults,
        },
        phaser: phaserReport,
      });
    }

    const anyFaults = setReports.some((r) => r.pixi.faults.length > 0 || r.phaser.faults.length > 0);
    await fetch("/report", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ok: !anyFaults,
        pixiVersion,
        phaserVersion,
        sets: setReports,
      }),
    });
  } catch (err) {
    await fetch("/report", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ok: false,
        error: String(err && err.stack || err),
      }),
    });
  }
})();
</script>
</body>
</html>`;
}
