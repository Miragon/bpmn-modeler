# Changelog

## [0.12.0](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.11.0...orca-v0.12.0) (2026-12-30)


### 🎉 New Features

* **bpmn-modeler:** mark what an outside change created or changed ([#3273](https://github.com/Miragon/bpmn-modeler/issues/3273)) [sync 455b43b] ([0ae8a2a](https://github.com/Miragon/bpmn-modeler/commit/0ae8a2a99bfa98fa7a592eb5813767060be83b51))


### 🐞 Bug Fixes

* **bpmn-modeler:** keep the error definitions of an edited external task ([#3304](https://github.com/Miragon/bpmn-modeler/issues/3304)) [sync 35077dc] ([fe6868c](https://github.com/Miragon/bpmn-modeler/commit/fe6868cc04c9316b5d99ee5be9be178cffef5724))
* **properties-panel:** keep the stored value of a field left unedited ([#3291](https://github.com/Miragon/bpmn-modeler/issues/3291)) [sync b3a398f] ([3a4e8ca](https://github.com/Miragon/bpmn-modeler/commit/3a4e8ca9981d5060b7400a2a26e21d912145d266))

## [0.11.0](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.10.1...orca-v0.11.0) (2026-12-22)


### ⚠ BREAKING CHANGES

* **bpmn-modeler:** patch the canvas for a peer's rename or move ([#3201](https://github.com/Miragon/bpmn-modeler/issues/3201)) [sync 2366b44]

### 🎉 New Features

* **bpmn-modeler:** keep undo steps a peer's patched change does not touch ([#3223](https://github.com/Miragon/bpmn-modeler/issues/3223)) [sync d47d2cd] ([93865f4](https://github.com/Miragon/bpmn-modeler/commit/93865f49f2de1c989d4a230e5b7d49b6966cad3b))
* **bpmn-modeler:** patch a co-writer's added, removed or replaced element ([#3263](https://github.com/Miragon/bpmn-modeler/issues/3263)) [sync c153900] ([a0eab6c](https://github.com/Miragon/bpmn-modeler/commit/a0eab6c1ac61e9eb3a5b6a4707762ea05a5db3bc))
* **bpmn-modeler:** patch a peer's change of a text the parse warns about ([#3232](https://github.com/Miragon/bpmn-modeler/issues/3232)) [sync f59fb04] ([d132f47](https://github.com/Miragon/bpmn-modeler/commit/d132f47cd2914e15eadbf6ee6a23d44b9229bf4f))
* **bpmn-modeler:** patch a peer's change of properties nothing draws ([#3241](https://github.com/Miragon/bpmn-modeler/issues/3241)) [sync f5fa1cd] ([d47a61c](https://github.com/Miragon/bpmn-modeler/commit/d47a61ce4d02249dda9f1e562fc2322b898f8dd3))
* **bpmn-modeler:** patch the canvas for a peer's rename or move ([#3201](https://github.com/Miragon/bpmn-modeler/issues/3201)) [sync 2366b44] ([e8f135b](https://github.com/Miragon/bpmn-modeler/commit/e8f135b85b290fddc63afb17a7c7f1f0c82553e3))


### 🐞 Bug Fixes

* **bpmn-modeler:** dock a patched connection as the import does ([#3259](https://github.com/Miragon/bpmn-modeler/issues/3259)) [sync bd6177e] ([980238a](https://github.com/Miragon/bpmn-modeler/commit/980238a29e031186d0d6ee55570f935c6e69ccb3))
* **bpmn-modeler:** put an element back at its old place on undo ([#3257](https://github.com/Miragon/bpmn-modeler/issues/3257)) [sync 8798275] ([7b28b6a](https://github.com/Miragon/bpmn-modeler/commit/7b28b6ac903b4b76a0bc8d3757e3ec41a13f7e08))
* **bpmn-modeler:** skip deferred canvas focus after the canvas is destroyed ([#3207](https://github.com/Miragon/bpmn-modeler/issues/3207)) [sync f30f7f5] ([7ab6c32](https://github.com/Miragon/bpmn-modeler/commit/7ab6c323ef962b49f48e913a568b1723dd579995))
* build the host css for chromium 122 to drop :-webkit-any() copies ([#3245](https://github.com/Miragon/bpmn-modeler/issues/3245)) [sync 354fcae] ([db436c9](https://github.com/Miragon/bpmn-modeler/commit/db436c91f877d2cd9584aeb903da01d787c660fd))
* **dmn-modeler:** refresh an open DRD search pad across an outside change ([#3228](https://github.com/Miragon/bpmn-modeler/issues/3228)) [sync 83d2e74] ([b8a912e](https://github.com/Miragon/bpmn-modeler/commit/b8a912ebcc4397c5b710c719a7edec9226977541))
* gate the dark default paint in the host builds on the dark page ([#3248](https://github.com/Miragon/bpmn-modeler/issues/3248)) [sync 72d0c30] ([607a1a5](https://github.com/Miragon/bpmn-modeler/commit/607a1a532eca2659e6b8ca9325645f84d8b01b9e))
* give the theme css selectors a key so large diagrams restyle faster ([#3246](https://github.com/Miragon/bpmn-modeler/issues/3246)) [sync c722228] ([584742b](https://github.com/Miragon/bpmn-modeler/commit/584742bc84a0a11ad2dd8887835f2ab16ee4cb16))
* **orca-plugin:** detect the engine from the namespace as the other hosts do ([#3202](https://github.com/Miragon/bpmn-modeler/issues/3202)) [sync ae7e65d] ([675d7ce](https://github.com/Miragon/bpmn-modeler/commit/675d7ce3c4c19fe1fcb26422c458870e5dedd69d))

## [0.10.1](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.10.0...orca-v0.10.1) (2026-12-16)


### 🐞 Bug Fixes

* **bpmn-modeler:** keep the lint issue list readable in dark mode ([#3158](https://github.com/Miragon/bpmn-modeler/issues/3158)) [sync 5c0c81c] ([efa61ca](https://github.com/Miragon/bpmn-modeler/commit/efa61ca7f073f1402561fbc35814e7859e8f7049))
* **orca-plugin:** drop experimental from the plugin name ([#3166](https://github.com/Miragon/bpmn-modeler/issues/3166)) [sync d09e08c] ([aa69cdb](https://github.com/Miragon/bpmn-modeler/commit/aa69cdb8e8ac27fd3d318a8f7873b3c227d56f5b))

## [0.10.0](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.9.0...orca-v0.10.0) (2026-12-14)


### 🎉 New Features

* **bpmn-webview:** make the canvas read-only while the document cannot be read ([#3050](https://github.com/Miragon/bpmn-modeler/issues/3050)) [sync c75c437] ([86cead8](https://github.com/Miragon/bpmn-modeler/commit/86cead83d4a1559fa2b8508b79b046af8da3abb6))


### 🐞 Bug Fixes

* **bpmn-modeler:** carry a running drag across a peer's re-import ([#3023](https://github.com/Miragon/bpmn-modeler/issues/3023)) [sync b180540] ([7d78250](https://github.com/Miragon/bpmn-modeler/commit/7d782508839747a105fe2f4a96f7ad5b9edefeb0))
* **bpmn-modeler:** drop pending panel input before an import ([#3022](https://github.com/Miragon/bpmn-modeler/issues/3022)) [sync 8a592b5] ([d82fcec](https://github.com/Miragon/bpmn-modeler/commit/d82fcec2dacc72a82c69516605fff700e14dcab3))
* **bpmn-modeler:** keep an open label editor across a peer's re-import ([#3024](https://github.com/Miragon/bpmn-modeler/issues/3024)) [sync ecafe34] ([011cd51](https://github.com/Miragon/bpmn-modeler/commit/011cd514d23491fc780309dbae2572501ca57604))
* **bpmn-modeler:** keep the file's DI order on export ([#3109](https://github.com/Miragon/bpmn-modeler/issues/3109)) [sync 974bdb1] ([53e2b81](https://github.com/Miragon/bpmn-modeler/commit/53e2b813770348d3a8b92477cd08d4a114aa6565))
* **bpmn-modeler:** put pending panel input back after an import ([#3031](https://github.com/Miragon/bpmn-modeler/issues/3031)) [sync 7fb6e87] ([fd391fc](https://github.com/Miragon/bpmn-modeler/commit/fd391fcc8cb955a51e5e3d3369a60bb51a50cb89))
* **bpmn-modeler:** recover the command stack after a command throws ([#3025](https://github.com/Miragon/bpmn-modeler/issues/3025)) [sync 731c53d] ([d3f4f0a](https://github.com/Miragon/bpmn-modeler/commit/d3f4f0a5e2db79d77b74f99c6219daee94c5cb8a))
* **bpmn-modeler:** refresh an open search pad across an outside change ([#3102](https://github.com/Miragon/bpmn-modeler/issues/3102)) [sync 6d71b5d] ([3e30044](https://github.com/Miragon/bpmn-modeler/commit/3e30044b538b55f65e1c79404d8659917645c086))
* **bpmn-modeler:** reject a text before the import clears the canvas ([#3053](https://github.com/Miragon/bpmn-modeler/issues/3053)) [sync 360fda3] ([88a0634](https://github.com/Miragon/bpmn-modeler/commit/88a063417abfb76ad1b2f23b09f6dcea4a5d0c1a))
* **bpmn-modeler:** stop first renames and pool moves rewriting other XML ([#3103](https://github.com/Miragon/bpmn-modeler/issues/3103)) [sync d5e66c7] ([8db7267](https://github.com/Miragon/bpmn-modeler/commit/8db7267a2ac2d5ac86e7fbe04b02c83631b68550))
* **bpmn-webview:** show an emptied BPMN document read-only on every host ([#3057](https://github.com/Miragon/bpmn-modeler/issues/3057)) [sync dfcaed7] ([8b9899f](https://github.com/Miragon/bpmn-modeler/commit/8b9899f61d1a1f5e9578b89cc3c2d9114e75fa26))
* **properties-panel:** keep a list item and its field across a re-import ([#3126](https://github.com/Miragon/bpmn-modeler/issues/3126)) [sync bba09f5] ([cb65d76](https://github.com/Miragon/bpmn-modeler/commit/cb65d761a16d850fb5c6e6ff043407899849d9e4))

## [0.9.0](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.8.1...orca-v0.9.0) (2026-12-08)


### 🎉 New Features

* **bpmn-modeler:** add the bottom-left island with Simulate and the lint chip ([#2970](https://github.com/Miragon/bpmn-modeler/issues/2970)) [sync cddb4f5] ([cfa2ff7](https://github.com/Miragon/bpmn-modeler/commit/cfa2ff72048a6400342149231bc8f168d0277002))
* **bpmn-modeler:** restyle the palette, context pad and popup menus ([#2968](https://github.com/Miragon/bpmn-modeler/issues/2968)) [sync 6a18190] ([2ca4e38](https://github.com/Miragon/bpmn-modeler/commit/2ca4e38e6f3a3e8008954da3e37ad2026c49f791))
* **dmn-modeler:** lead back to the DRD with a named View DRD button ([#2972](https://github.com/Miragon/bpmn-modeler/issues/2972)) [sync c5354f6] ([cc3268f](https://github.com/Miragon/bpmn-modeler/commit/cc3268fecc49a4bb9b9a7357da0fc0c70ac8d258))
* **dmn-modeler:** restyle the decision table ([#2971](https://github.com/Miragon/bpmn-modeler/issues/2971)) [sync 728b3d2] ([44bf9bb](https://github.com/Miragon/bpmn-modeler/commit/44bf9bbcc3f9c0ab23f40d4007fe580e78d25c44))
* **dmn-modeler:** restyle the DRD palette and context pad ([#2969](https://github.com/Miragon/bpmn-modeler/issues/2969)) [sync 30f6051] ([60b2995](https://github.com/Miragon/bpmn-modeler/commit/60b29950100523ef78590904f6e76a06418daf76))
* **dmn-modeler:** simulate decisions from the bottom-left island ([#2974](https://github.com/Miragon/bpmn-modeler/issues/2974)) [sync d0e474d] ([5be10f3](https://github.com/Miragon/bpmn-modeler/commit/5be10f3a8f9a6738bf88372d244583c39fc274e5))
* draw the BPMN and DRD canvas with the brand roles ([#2964](https://github.com/Miragon/bpmn-modeler/issues/2964)) [sync b15e79d] ([6179723](https://github.com/Miragon/bpmn-modeler/commit/6179723636d76f5fcbf3891e6249006ad2c70bbf))
* **modeler-browser:** add the bottom-right view island with zoom controls ([#2973](https://github.com/Miragon/bpmn-modeler/issues/2973)) [sync b577b86] ([e6319cb](https://github.com/Miragon/bpmn-modeler/commit/e6319cb0d589b0c6fcbe2e4b4f87c743b6f47db7))
* restyle the properties panel with the brand roles ([#2966](https://github.com/Miragon/bpmn-modeler/issues/2966)) [sync 5fc3031] ([0ee0432](https://github.com/Miragon/bpmn-modeler/commit/0ee0432fff640f348be27ef2d316468ae38bd962))
* set the modelers' chrome in Geist ([#2963](https://github.com/Miragon/bpmn-modeler/issues/2963)) [sync e1f9ee8] ([4114639](https://github.com/Miragon/bpmn-modeler/commit/41146393d10897ff0164186d1d33979baa5671e0))


### 🐞 Bug Fixes

* **dmn-modeler:** apply waiting view input before dmn-js clears the view ([#2950](https://github.com/Miragon/bpmn-modeler/issues/2950)) [sync b56f1a2] ([6466bc2](https://github.com/Miragon/bpmn-modeler/commit/6466bc22bee6e3dc2aa9ca7997116c31c59b7118))
* **modeler-types:** set a history ttl in the new dmn file scaffold ([#2949](https://github.com/Miragon/bpmn-modeler/issues/2949)) [sync 7e47320] ([75822c3](https://github.com/Miragon/bpmn-modeler/commit/75822c35a8a4a2e2b007d3efb5be181b7ee918cc))

## [0.8.1](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.8.0...orca-v0.8.1) (2026-12-02)


### 🐞 Bug Fixes

* **dmn-modeler:** bump dmn-js-simulation to 0.5.2 for multi-value string cells ([#2919](https://github.com/Miragon/bpmn-modeler/issues/2919)) [sync f4dead0] ([50f1abb](https://github.com/Miragon/bpmn-modeler/commit/50f1abb00fd62b214196b6bb65f0cfada7c1172f))

## [0.8.0](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.7.0...orca-v0.8.0) (2026-12-02)


### 🎉 New Features

* **orca-plugin:** leave element templates and copy as image out of Orca ([#2835](https://github.com/Miragon/bpmn-modeler/issues/2835)) [sync 7e3cdc1] ([b252d6d](https://github.com/Miragon/bpmn-modeler/commit/b252d6d47c0b6ff4ed791337bf5bacbc7764cccb))


### 🐞 Bug Fixes

* **append-menu:** mount the append menu inside the canvas container ([#2902](https://github.com/Miragon/bpmn-modeler/issues/2902)) [sync 9192362] ([c6b4cbc](https://github.com/Miragon/bpmn-modeler/commit/c6b4cbc5e8c63c82cf926af26d1df7327e230bf6))
* **bpmn-modeler:** restore the modeling behaviours token simulation replaces ([#2828](https://github.com/Miragon/bpmn-modeler/issues/2828)) [sync 5b55e74] ([657801a](https://github.com/Miragon/bpmn-modeler/commit/657801a65b5110f95d4fc8767e18de6c6e4853ed))
* **deps:** bump bpmn-modeler-i18n to 0.2.2 and fill translation gaps ([#2860](https://github.com/Miragon/bpmn-modeler/issues/2860)) [sync e42c699] ([0da7728](https://github.com/Miragon/bpmn-modeler/commit/0da7728959886f0f5ed3e44c8c9e5c04f3b7d80e))
* **deps:** bump bpmnlint to 12.2.0 and Miragon rules to 0.25.0 ([#2832](https://github.com/Miragon/bpmn-modeler/issues/2832)) [sync b2ef03d] ([3486190](https://github.com/Miragon/bpmn-modeler/commit/34861903f2fa38c5cf463eee6cc87feb5f8ec03f))
* **dmn-modeler:** translate the DMN simulation ([#2864](https://github.com/Miragon/bpmn-modeler/issues/2864)) [sync ae009d5] ([c5c4d53](https://github.com/Miragon/bpmn-modeler/commit/c5c4d538506bc509d43fffa9221dc1b0e473fdd1))
* **orca-plugin:** ship the Orca plugin without sourcemaps ([#2910](https://github.com/Miragon/bpmn-modeler/issues/2910)) [sync 88c050a] ([e91408c](https://github.com/Miragon/bpmn-modeler/commit/e91408c893854cb48a7a0e0c4f2c5fbdd4fe6a13))

## [0.7.0](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.6.0...orca-v0.7.0) (2026-11-24)


### 🎉 New Features

* **orca-plugin:** open bpmn without the mode switch ([#2798](https://github.com/Miragon/bpmn-modeler/issues/2798)) [sync ea74f63] ([02f6297](https://github.com/Miragon/bpmn-modeler/commit/02f62976abd3735543225ef9ae8759b2b044215f))

## [0.6.0](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.5.0...orca-v0.6.0) (2026-11-23)


### 🎉 New Features

* **bpmn-modeler:** draw Camunda 7 transaction boundaries in Miragon blue ([#2581](https://github.com/Miragon/bpmn-modeler/issues/2581)) [sync 0969f58] ([9b929bc](https://github.com/Miragon/bpmn-modeler/commit/9b929bc0116d142c87a1bf5c229a043199daa36c))


### 🐞 Bug Fixes

* **bpmn-layout:** move each label once when formatting ([#2572](https://github.com/Miragon/bpmn-modeler/issues/2572)) [sync 1f2f555] ([0f06f50](https://github.com/Miragon/bpmn-modeler/commit/0f06f50452c02587b8b2eb37391b870ef42bacb3))
* **bpmn-modeler:** lint a diagram against the engine version it targets ([#2752](https://github.com/Miragon/bpmn-modeler/issues/2752)) [sync d807575] ([51512d9](https://github.com/Miragon/bpmn-modeler/commit/51512d97382019349a855be0e4d7d8f7443525c4))

## [0.5.0](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.4.0...orca-v0.5.0) (2026-11-18)


### 🎉 New Features

* offer "Generate from name" under the ID field of the properties panel in Design and Implement mode ([#2347](https://github.com/Miragon/bpmn-modeler/issues/2347))

## [0.4.0](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.3.1...orca-v0.4.0) (2026-11-14)


### 🎉 New Features

* **add-ons-webview:** show readme, license and stars in the add-on detail ([#2467](https://github.com/Miragon/bpmn-modeler/issues/2467)) [sync 8b57378] ([4711467](https://github.com/Miragon/bpmn-modeler/commit/4711467e5f37379a56081d8534610615baa2356c))
* **bpmn-diff:** return one element's XML without its children and diagram data ([#2461](https://github.com/Miragon/bpmn-modeler/issues/2461)) [sync 93096fa] ([73dfe03](https://github.com/Miragon/bpmn-modeler/commit/73dfe030192cd30b4924658bccb1b3ba32b5b9d3))
* **bpmn-modeler:** add reloadDiagram that keeps the view across a re-import ([#2427](https://github.com/Miragon/bpmn-modeler/issues/2427)) ([f6ff334](https://github.com/Miragon/bpmn-modeler/commit/f6ff334f5b58d396f1b3335710799bf6d3c17177))
* **bpmn-modeler:** give the diff legend the miragon look ([#2436](https://github.com/Miragon/bpmn-modeler/issues/2436)) [sync 291a060] ([22b9fb2](https://github.com/Miragon/bpmn-modeler/commit/22b9fb29502e4bd506631a78cd0a73e06718bc1e))
* **bpmn-modeler:** keep both diff panes on the same subprocess plane ([#2443](https://github.com/Miragon/bpmn-modeler/issues/2443)) [sync 378c141] ([ed31c8d](https://github.com/Miragon/bpmn-modeler/commit/ed31c8d3e199115d1b75bc86904379d99a8ad89f))
* **bpmn-modeler:** publish the surface checks hosts duck-type ([#2420](https://github.com/Miragon/bpmn-modeler/issues/2420)) ([0109615](https://github.com/Miragon/bpmn-modeler/commit/01096152c1e9b00affcedd63751abfeb4c7af5bd))
* **bpmn-modeler:** restyle the diff view after Diagit's diff panel ([#2442](https://github.com/Miragon/bpmn-modeler/issues/2442)) [sync c4f0e69] ([408237a](https://github.com/Miragon/bpmn-modeler/commit/408237a175ed62d21fa02dd4ac267538c644d3f4))
* **bpmn-webview:** open an element's XML changes from the diff pane's context pad ([#2462](https://github.com/Miragon/bpmn-modeler/issues/2462)) [sync ff660b7] ([96d865c](https://github.com/Miragon/bpmn-modeler/commit/96d865c575d8f384319de02ac29a25384cb30260))
* **model-navigation:** open and preview a start event's linked form ([#2460](https://github.com/Miragon/bpmn-modeler/issues/2460)) [sync f1dd92f] ([6414d46](https://github.com/Miragon/bpmn-modeler/commit/6414d464c797688f13f543dc058b9ab9b3a3c5f3))
* **modeler-core:** open an add-on's details in an editor tab ([#2382](https://github.com/Miragon/bpmn-modeler/issues/2382)) [sync 63b09b6] ([7c28a72](https://github.com/Miragon/bpmn-modeler/commit/7c28a7204d9d75bdcb6a8d3226a048f2a1a2bf8c))


### 🐞 Bug Fixes

* **append-menu:** one rule for what counts as a template popup entry ([#2425](https://github.com/Miragon/bpmn-modeler/issues/2425)) [sync 59f7b92] ([858d1c6](https://github.com/Miragon/bpmn-modeler/commit/858d1c6db6208ea53c86cd8ed60875caa5ad6b36))


### 🔨 Refactoring

* **modeler-types:** decide once whether a document is blank ([#2410](https://github.com/Miragon/bpmn-modeler/issues/2410)) ([b382775](https://github.com/Miragon/bpmn-modeler/commit/b382775c4d87aab8bd4391c1a104ea0850c06e4c))
* **shared:** build the properties-panel chrome once for every editor page ([#2435](https://github.com/Miragon/bpmn-modeler/issues/2435)) ([bc04fd8](https://github.com/Miragon/bpmn-modeler/commit/bc04fd85038752abe4136a7d9b95e33b12ee63d7))


### 📔 Documentation

* **orca-plugin:** explain why the plugin shows no diagram diff ([#2399](https://github.com/Miragon/bpmn-modeler/issues/2399)) ([44d6254](https://github.com/Miragon/bpmn-modeler/commit/44d6254c36b8e0b8a4e68f028d2cf1c1a07b89fc))


### 🛠️ Misc

* **build:** share one vite preset across the modeler bundles ([#2437](https://github.com/Miragon/bpmn-modeler/issues/2437)) ([97d5991](https://github.com/Miragon/bpmn-modeler/commit/97d5991faf8805485831bc2f6b63ecfd91a09d15))
* **orca-plugin:** move to @miragon/modeler-shell 0.14.1 and its smaller Orca smoke ([#2376](https://github.com/Miragon/bpmn-modeler/issues/2376)) ([2158247](https://github.com/Miragon/bpmn-modeler/commit/2158247cdf7a8a54bd1493f956ebb12d8c0fd721))

## [0.3.1](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.3.0...orca-v0.3.1) (2026-11-12)


### 🛠️ Misc

* **orca-plugin:** run the Orca smoke on Miragon/orca-modelers' shared Orca runtime ([#2369](https://github.com/Miragon/bpmn-modeler/issues/2369)) ([862b8a0](https://github.com/Miragon/bpmn-modeler/commit/862b8a02ff146857a91bf6d6706fbca7d02199f6))
* **orca-plugin:** take setup-orca and publish-plugin from Miragon/orca-plugin-kit ([#2375](https://github.com/Miragon/bpmn-modeler/issues/2375)) ([808c58c](https://github.com/Miragon/bpmn-modeler/commit/808c58c82ff379161b43a99d2d2011ea089088ba))

## [0.3.0](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.2.0...orca-v0.3.0) (2026-11-12)


### 🎉 New Features

* **add-ons-webview:** render the add-on catalog in a host-neutral webview ([#2308](https://github.com/Miragon/bpmn-modeler/issues/2308)) [sync aace17c] ([799a005](https://github.com/Miragon/bpmn-modeler/commit/799a00522f925d9ee58d6f54f01c30a3b90c47db))
* **bpmn-modeler:** keep hidden element templates out of new choices ([#2301](https://github.com/Miragon/bpmn-modeler/issues/2301)) [sync 2d6033d] ([e40e3c8](https://github.com/Miragon/bpmn-modeler/commit/e40e3c8bfaa5f74c88a80882d01e5f68c50d0541))
* **dmn-diff:** show DMN changes in a visual diff of DRD and decision tables ([#2359](https://github.com/Miragon/bpmn-modeler/issues/2359)) [sync e66b46d] ([3171794](https://github.com/Miragon/bpmn-modeler/commit/317179489e12fcea5feff4361b130d558d23dba3))
* fit the diagram to the view from a canvas button ([#2343](https://github.com/Miragon/bpmn-modeler/issues/2343)) [sync 00da896] ([86091c1](https://github.com/Miragon/bpmn-modeler/commit/86091c149da7d5869d4a784554d6c7d26188b45b))
* **modeler-core:** add form engine and shared language selection ([#2341](https://github.com/Miragon/bpmn-modeler/issues/2341)) [sync c28a403] ([d152df2](https://github.com/Miragon/bpmn-modeler/commit/d152df2b63a9c887be2c6e5461d66538b7799664))
* **modeler-core:** list element templates and marketplaces in the add-on catalog ([#2296](https://github.com/Miragon/bpmn-modeler/issues/2296)) [sync d7dd275] ([4eab152](https://github.com/Miragon/bpmn-modeler/commit/4eab1525a247dd18626a3de5ee6d9a98783e86bf))
* open the add-ons that need review from a command in both hosts ([#2335](https://github.com/Miragon/bpmn-modeler/issues/2335)) [sync 18ddb38] ([16bf46d](https://github.com/Miragon/bpmn-modeler/commit/16bf46ddb234058eaa65e4a27e80f84d1dde248b))
* replace the canvas focus reticle with a focus ring ([#2342](https://github.com/Miragon/bpmn-modeler/issues/2342)) ([3f64891](https://github.com/Miragon/bpmn-modeler/commit/3f648910c76288ec018eaa25a2d9743ca7b33f42))
* show the canvas keyboard focus as a dot on the fit button ([#2362](https://github.com/Miragon/bpmn-modeler/issues/2362)) [sync 0f56772] ([370fd65](https://github.com/Miragon/bpmn-modeler/commit/370fd65108f77cc65dbf5218153d0a219c0a193f))


### 🐞 Bug Fixes

* **element-template-chooser:** preview the first choice of a required dropdown ([#2351](https://github.com/Miragon/bpmn-modeler/issues/2351)) [sync 64a5abf] ([949b86e](https://github.com/Miragon/bpmn-modeler/commit/949b86e48bab29990802551d28b9cc00d628d69c))
* **element-template-chooser:** show Boolean and Number values in the previews ([#2357](https://github.com/Miragon/bpmn-modeler/issues/2357)) [sync 7095db6] ([54d895d](https://github.com/Miragon/bpmn-modeler/commit/54d895dec7f0009e6ee1c3f92568a5c2b0166024))


### 📔 Documentation

* rewrite READMEs for users, move package reference to the docs ([#2331](https://github.com/Miragon/bpmn-modeler/issues/2331)) ([6177741](https://github.com/Miragon/bpmn-modeler/commit/6177741ca798c7c86da068cabb1e4802cb187e6a))


### 🛠️ Misc

* **deps:** bump the bpmn-io group except @bpmn-io/properties-panel ([#2123](https://github.com/Miragon/bpmn-modeler/issues/2123)) ([4a03893](https://github.com/Miragon/bpmn-modeler/commit/4a0389337341a562ed9e2b366df1e175c7adf5cb))
* **deps:** bump the npm-minor-patch group across 1 directory with 24 updates ([#2334](https://github.com/Miragon/bpmn-modeler/issues/2334)) ([0f3f59d](https://github.com/Miragon/bpmn-modeler/commit/0f3f59db46031a56defb0a48e839c50de4f17a00))

## [0.2.0](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.1.1...orca-v0.2.0) (2026-11-09)


### 🎉 New Features

* **modeler-core:** load approved workspace bpmn-js plugins in VS Code ([#2251](https://github.com/Miragon/bpmn-modeler/issues/2251)) [sync 5457858] ([7107b52](https://github.com/Miragon/bpmn-modeler/commit/7107b529e1d4d7f23f584420b315d2b4c38cfd35))
* **orca-plugin:** open an example process from Orca's Try it button and + menu ([#2277](https://github.com/Miragon/bpmn-modeler/issues/2277)) ([41a7fee](https://github.com/Miragon/bpmn-modeler/commit/41a7fee508ae8ee70abc3be807e82f29fcf2737a))

## [0.1.1](https://github.com/Miragon/bpmn-modeler/compare/orca-v0.1.0...orca-v0.1.1) (2026-11-08)


### 🐞 Bug Fixes

* **orca-plugin:** ship the icon fonts as WOFF only, as Orca's directory refuses EOT files ([#2260](https://github.com/Miragon/bpmn-modeler/issues/2260)) ([5850437](https://github.com/Miragon/bpmn-modeler/commit/585043721f1fd45763c9e5f8824e037db7fed1b7))

## 0.1.0 (2026-11-08)


### 🎉 New Features

* **orca-plugin:** open .bpmn and .dmn files in Orca ([#2210](https://github.com/Miragon/bpmn-modeler/issues/2210)) ([b7d4773](https://github.com/Miragon/bpmn-modeler/commit/b7d4773f0aa9e80d757a87b8ed613a923e2d7db0))


### 📔 Documentation

* make the store images with the product-shots skill and rewrite the store READMEs ([#2254](https://github.com/Miragon/bpmn-modeler/issues/2254)) ([4eb590a](https://github.com/Miragon/bpmn-modeler/commit/4eb590a154b892e19ce9d6f1e06e7b25555d65dd))
* write each README for one reader, its users or its developers ([#2253](https://github.com/Miragon/bpmn-modeler/issues/2253)) ([3d28322](https://github.com/Miragon/bpmn-modeler/commit/3d28322c3ad26e0038fb88fc90f3dd44dc4a1417))
