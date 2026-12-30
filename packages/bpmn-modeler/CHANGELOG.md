# Changelog

## [2.1.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v2.0.0...bpmn-modeler-v2.1.0) (2026-12-30)


### 🎉 New Features

* **bpmn-modeler:** mark what an outside change created or changed ([#3273](https://github.com/Miragon/bpmn-modeler/issues/3273)) [sync 455b43b] ([0ae8a2a](https://github.com/Miragon/bpmn-modeler/commit/0ae8a2a99bfa98fa7a592eb5813767060be83b51))
* **bpmn-modeler:** show where peers are working on the canvas ([#3297](https://github.com/Miragon/bpmn-modeler/issues/3297)) [sync 3a0608d] ([608a396](https://github.com/Miragon/bpmn-modeler/commit/608a396a27008c75a5b55d8a27f222e5c45fe9e7))
* **peer-presence:** draw peers' pointers and report the user's own ([#3314](https://github.com/Miragon/bpmn-modeler/issues/3314)) [sync 925bf2b] ([0dba7d5](https://github.com/Miragon/bpmn-modeler/commit/0dba7d517325a89f08b7b6d4727ca98e716ad237))
* **peer-presence:** report what the user selects ([#3311](https://github.com/Miragon/bpmn-modeler/issues/3311)) [sync a13149f] ([9a8a9f4](https://github.com/Miragon/bpmn-modeler/commit/9a8a9f4f3c66cd04e64657a4d7b0b2af3626c385))


### 🐞 Bug Fixes

* **bpmn-modeler:** keep the error definitions of an edited external task ([#3304](https://github.com/Miragon/bpmn-modeler/issues/3304)) [sync 35077dc] ([fe6868c](https://github.com/Miragon/bpmn-modeler/commit/fe6868cc04c9316b5d99ee5be9be178cffef5724))
* **properties-panel:** keep the stored value of a field left unedited ([#3291](https://github.com/Miragon/bpmn-modeler/issues/3291)) [sync b3a398f] ([3a4e8ca](https://github.com/Miragon/bpmn-modeler/commit/3a4e8ca9981d5060b7400a2a26e21d912145d266))

## [2.0.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.15.1...bpmn-modeler-v2.0.0) (2026-12-22)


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
* **bpmn-modeler:** stop the mode hint from promising a platform action ([#3217](https://github.com/Miragon/bpmn-modeler/issues/3217)) [sync 07300d8] ([52a2200](https://github.com/Miragon/bpmn-modeler/commit/52a2200c8013677128e5c4c6740d23c332cf512b))
* give the theme css selectors a key so large diagrams restyle faster ([#3246](https://github.com/Miragon/bpmn-modeler/issues/3246)) [sync c722228] ([584742b](https://github.com/Miragon/bpmn-modeler/commit/584742bc84a0a11ad2dd8887835f2ab16ee4cb16))

## [1.15.1](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.15.0...bpmn-modeler-v1.15.1) (2026-12-16)


### 🐞 Bug Fixes

* **bpmn-modeler:** keep the lint issue list readable in dark mode ([#3158](https://github.com/Miragon/bpmn-modeler/issues/3158)) [sync 5c0c81c] ([efa61ca](https://github.com/Miragon/bpmn-modeler/commit/efa61ca7f073f1402561fbc35814e7859e8f7049))

## [1.15.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.14.0...bpmn-modeler-v1.15.0) (2026-12-14)


### 🎉 New Features

* **bpmn-webview:** make the canvas read-only while the document cannot be read ([#3050](https://github.com/Miragon/bpmn-modeler/issues/3050)) [sync c75c437] ([86cead8](https://github.com/Miragon/bpmn-modeler/commit/86cead83d4a1559fa2b8508b79b046af8da3abb6))
* **modeler-core:** tell the user when the page loses an edit ([#3036](https://github.com/Miragon/bpmn-modeler/issues/3036)) [sync c150e78] ([408d010](https://github.com/Miragon/bpmn-modeler/commit/408d0106cd4545f9838f58e27662b106100b03df))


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
* **deps:** drop the bpmn-js-properties-panel patch now that 5.65.4 reconciles early selections ([#3047](https://github.com/Miragon/bpmn-modeler/issues/3047)) [sync 209d377] ([95ab3d9](https://github.com/Miragon/bpmn-modeler/commit/95ab3d9bee805bd4945629b1f620a9a2b46461cd))
* **properties-panel:** keep a list item and its field across a re-import ([#3126](https://github.com/Miragon/bpmn-modeler/issues/3126)) [sync bba09f5] ([cb65d76](https://github.com/Miragon/bpmn-modeler/commit/cb65d761a16d850fb5c6e6ff043407899849d9e4))

## [1.14.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.13.0...bpmn-modeler-v1.14.0) (2026-12-08)


### 🎉 New Features

* add neutral theme roles and a high-contrast mode to the modelers ([#2961](https://github.com/Miragon/bpmn-modeler/issues/2961)) [sync 6c3ac91] ([d052f28](https://github.com/Miragon/bpmn-modeler/commit/d052f281e954bd4ed7078b642dd331738ca9410c))
* **bpmn-modeler:** add the bottom-left island with Simulate and the lint chip ([#2970](https://github.com/Miragon/bpmn-modeler/issues/2970)) [sync cddb4f5] ([cfa2ff7](https://github.com/Miragon/bpmn-modeler/commit/cfa2ff72048a6400342149231bc8f168d0277002))
* **bpmn-modeler:** draw element template icons in View mode and the diff ([#2982](https://github.com/Miragon/bpmn-modeler/issues/2982)) [sync 4da35b3] ([ee7fe6a](https://github.com/Miragon/bpmn-modeler/commit/ee7fe6ab2b08bbbca7ff023dbfbd352d3e7519ed))
* **bpmn-modeler:** restyle the palette, context pad and popup menus ([#2968](https://github.com/Miragon/bpmn-modeler/issues/2968)) [sync 6a18190] ([2ca4e38](https://github.com/Miragon/bpmn-modeler/commit/2ca4e38e6f3a3e8008954da3e37ad2026c49f791))
* **bpmn-modeler:** show the modes as tabs in the properties panel ([#2967](https://github.com/Miragon/bpmn-modeler/issues/2967)) [sync c04ee31] ([02e57b1](https://github.com/Miragon/bpmn-modeler/commit/02e57b107f8ff315ff62aff7919090d58bc45cb5))
* colour the diff and merge views with the brand roles ([#2965](https://github.com/Miragon/bpmn-modeler/issues/2965)) [sync db630a1] ([0ba89f3](https://github.com/Miragon/bpmn-modeler/commit/0ba89f3d911ba4dfd77bc5ad3d5081feec9bf6d0))
* draw the BPMN and DRD canvas with the brand roles ([#2964](https://github.com/Miragon/bpmn-modeler/issues/2964)) [sync b15e79d] ([6179723](https://github.com/Miragon/bpmn-modeler/commit/6179723636d76f5fcbf3891e6249006ad2c70bbf))
* **modeler-browser:** add the bottom-right view island with zoom controls ([#2973](https://github.com/Miragon/bpmn-modeler/issues/2973)) [sync b577b86] ([e6319cb](https://github.com/Miragon/bpmn-modeler/commit/e6319cb0d589b0c6fcbe2e4b4f87c743b6f47db7))
* restyle the properties panel with the brand roles ([#2966](https://github.com/Miragon/bpmn-modeler/issues/2966)) [sync 5fc3031] ([0ee0432](https://github.com/Miragon/bpmn-modeler/commit/0ee0432fff640f348be27ef2d316468ae38bd962))
* set the modelers' chrome in Geist ([#2963](https://github.com/Miragon/bpmn-modeler/issues/2963)) [sync e1f9ee8] ([4114639](https://github.com/Miragon/bpmn-modeler/commit/41146393d10897ff0164186d1d33979baa5671e0))


### 🐞 Bug Fixes

* **modeler-types:** ship type declarations that pass skipLibCheck: false ([#2953](https://github.com/Miragon/bpmn-modeler/issues/2953)) [sync 534e8a0] ([c681197](https://github.com/Miragon/bpmn-modeler/commit/c68119779586b6ae0f8ba9fce03faf190cf7bd99))

## [1.13.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.12.0...bpmn-modeler-v1.13.0) (2026-12-02)


### 🎉 New Features

* **bpmn-modeler:** add an experimental mode session over kernel surfaces ([#2895](https://github.com/Miragon/bpmn-modeler/issues/2895)) [sync f647306] ([fc86fe2](https://github.com/Miragon/bpmn-modeler/commit/fc86fe27221053726a34ba6f574c9b000d6bb383))
* **bpmn-modeler:** publish experimental /features entries and their sheets ([#2893](https://github.com/Miragon/bpmn-modeler/issues/2893)) [sync 180efcc] ([2e4fac4](https://github.com/Miragon/bpmn-modeler/commit/2e4fac477ffdd1e8c0f80c3657cd819db07288bb))
* **bpmn-modeler:** publish the experimental /kernel entry and kernel.css ([#2891](https://github.com/Miragon/bpmn-modeler/issues/2891)) [sync 6ca5d24] ([ffd568e](https://github.com/Miragon/bpmn-modeler/commit/ffd568e8f7879d371fcab48da6c39b200c0df60c))


### 🐞 Bug Fixes

* **append-menu:** mount the append menu inside the canvas container ([#2902](https://github.com/Miragon/bpmn-modeler/issues/2902)) [sync 9192362] ([c6b4cbc](https://github.com/Miragon/bpmn-modeler/commit/c6b4cbc5e8c63c82cf926af26d1df7327e230bf6))
* **bpmn-modeler:** open the template preview's FEEL popups in its panel ([#2877](https://github.com/Miragon/bpmn-modeler/issues/2877)) [sync 980ae6d] ([85bcae8](https://github.com/Miragon/bpmn-modeler/commit/85bcae8b2363dd7aa0fd4f2c12c71538f431c479))
* **bpmn-modeler:** restore the modeling behaviours token simulation replaces ([#2828](https://github.com/Miragon/bpmn-modeler/issues/2828)) [sync 5b55e74] ([657801a](https://github.com/Miragon/bpmn-modeler/commit/657801a65b5110f95d4fc8767e18de6c6e4853ed))
* **bpmn-modeler:** ship relative font urls in viewer, design and theme css ([#2899](https://github.com/Miragon/bpmn-modeler/issues/2899)) [sync 5b397ac] ([3daac80](https://github.com/Miragon/bpmn-modeler/commit/3daac8076b774c2909b42b7e9edfe6c63fa5c47b))
* **bpmn-modeler:** stop the dark theme sheets from painting the host page ([#2890](https://github.com/Miragon/bpmn-modeler/issues/2890)) [sync 9e535bd] ([c747298](https://github.com/Miragon/bpmn-modeler/commit/c747298efd06ac9601721c49eaa9fa2c944d96d5))
* **deps:** bump bpmn-modeler-i18n to 0.2.2 and fill translation gaps ([#2860](https://github.com/Miragon/bpmn-modeler/issues/2860)) [sync e42c699] ([0da7728](https://github.com/Miragon/bpmn-modeler/commit/0da7728959886f0f5ed3e44c8c9e5c04f3b7d80e))
* **deps:** bump bpmnlint to 12.2.0 and Miragon rules to 0.25.0 ([#2832](https://github.com/Miragon/bpmn-modeler/issues/2832)) [sync b2ef03d] ([3486190](https://github.com/Miragon/bpmn-modeler/commit/34861903f2fa38c5cf463eee6cc87feb5f8ec03f))
* **element-template-chooser:** confine the template chooser to the canvas ([#2903](https://github.com/Miragon/bpmn-modeler/issues/2903)) [sync 67526e5] ([297e59d](https://github.com/Miragon/bpmn-modeler/commit/297e59dff3fc98190903f15bd80f86f4cb6bf448))

## [1.12.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.11.0...bpmn-modeler-v1.12.0) (2026-11-23)


### 🎉 New Features

* **bpmn-modeler:** draw Camunda 7 transaction boundaries in Miragon blue ([#2581](https://github.com/Miragon/bpmn-modeler/issues/2581)) [sync 0969f58] ([9b929bc](https://github.com/Miragon/bpmn-modeler/commit/9b929bc0116d142c87a1bf5c229a043199daa36c))
* **viewer:** let a diff pane select the change its stepper lands on ([#2557](https://github.com/Miragon/bpmn-modeler/issues/2557)) [sync be9720a] ([d4c8fe8](https://github.com/Miragon/bpmn-modeler/commit/d4c8fe8061c487607df3e491f3970251e3523864))


### 🐞 Bug Fixes

* **bpmn-layout:** count waypoints half a unit apart as a repeat when cleaning up a diagram ([#2675](https://github.com/Miragon/bpmn-modeler/issues/2675)) [sync b94f892] ([2e447ab](https://github.com/Miragon/bpmn-modeler/commit/2e447ab782c27984e09d95c695531af7093e09b9))
* **bpmn-layout:** move each label once when formatting ([#2572](https://github.com/Miragon/bpmn-modeler/issues/2572)) [sync 1f2f555] ([0f06f50](https://github.com/Miragon/bpmn-modeler/commit/0f06f50452c02587b8b2eb37391b870ef42bacb3))
* **bpmn-modeler:** lint a diagram against the engine version it targets ([#2752](https://github.com/Miragon/bpmn-modeler/issues/2752)) [sync d807575] ([51512d9](https://github.com/Miragon/bpmn-modeler/commit/51512d97382019349a855be0e4d7d8f7443525c4))
* **diff:** draw the bpmn and dmn diffs like diagit ([#2750](https://github.com/Miragon/bpmn-modeler/issues/2750)) [sync 42ac575] ([ebe3922](https://github.com/Miragon/bpmn-modeler/commit/ebe3922b6b131cd407c483c8fb90c11e27ba3c6a))

## [1.11.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.10.0...bpmn-modeler-v1.11.0) (2026-11-18)


### 🎉 New Features

* generate element ids from names: "Generate from name" under the ID field, `proposeElementIds` and `renameElementIds` on the modeler handle, the `elementIdsFollowName` setting and `createElementIdConvention` in `@miragon/bpmn-modeler/lint` ([#2347](https://github.com/Miragon/bpmn-modeler/issues/2347))


### 🐞 Bug Fixes

* **viewer:** leave an element that is already selected as it is when `DiffViewer.mirrorSelection` mirrors it ([#2521](https://github.com/Miragon/bpmn-modeler/issues/2521))

## [1.10.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.9.0...bpmn-modeler-v1.10.0) (2026-11-16)


### 🎉 New Features

* **bpmn-merge:** build a valid BPMN file from the merge decisions ([#2472](https://github.com/Miragon/bpmn-modeler/issues/2472)) ([97a37d2](https://github.com/Miragon/bpmn-modeler/commit/97a37d28ea5f1fcfa59e239698b70642308791a9))
* **bpmn-merge:** classify each element of a three-way BPMN merge ([#2470](https://github.com/Miragon/bpmn-modeler/issues/2470)) ([2f21eda](https://github.com/Miragon/bpmn-modeler/commit/2f21eda36d80533c9e45f79d7cfbe13cc7f316e6))
* **bpmn-merge:** keep the chosen elements free of dangling references ([#2471](https://github.com/Miragon/bpmn-modeler/issues/2471)) ([0fd8330](https://github.com/Miragon/bpmn-modeler/commit/0fd8330c91c00a111e9681d71d89d3ff8bdaf0a5))


### 🔨 Refactoring

* **bpmn-diff:** snapshot every element of a version from one parse ([#2469](https://github.com/Miragon/bpmn-modeler/issues/2469)) ([d891319](https://github.com/Miragon/bpmn-modeler/commit/d891319b554aeeab6dbf16ace85878dba7097f1f))


### 🛠️ Misc

* **ci:** scan kotlin, submit the gradle graph, group security updates ([#2474](https://github.com/Miragon/bpmn-modeler/issues/2474)) ([c0ff73f](https://github.com/Miragon/bpmn-modeler/commit/c0ff73f4aac9a1593b8c76087c2b45abb157215e))
* **deps:** refresh transitive dependencies with open advisories ([#2475](https://github.com/Miragon/bpmn-modeler/issues/2475)) ([a316227](https://github.com/Miragon/bpmn-modeler/commit/a316227351d44e96d6dba119ac96977fcb14c007))

## [1.9.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.8.1...bpmn-modeler-v1.9.0) (2026-11-14)


### 🎉 New Features

* **add-ons-webview:** show readme, license and stars in the add-on detail ([#2467](https://github.com/Miragon/bpmn-modeler/issues/2467)) ([8b57378](https://github.com/Miragon/bpmn-modeler/commit/8b5737861d2acf35e3cb0fbd9b1739d076dc3f5a))
* **bpmn-diff:** return one element's XML without its children and diagram data ([#2461](https://github.com/Miragon/bpmn-modeler/issues/2461)) ([93096fa](https://github.com/Miragon/bpmn-modeler/commit/93096fada755dd1ef773444d4bdaa36706491fb0))
* **bpmn-modeler:** add reloadDiagram that keeps the view across a re-import ([#2427](https://github.com/Miragon/bpmn-modeler/issues/2427)) ([f6ff334](https://github.com/Miragon/bpmn-modeler/commit/f6ff334f5b58d396f1b3335710799bf6d3c17177))
* **bpmn-modeler:** give the diff legend the miragon look ([#2436](https://github.com/Miragon/bpmn-modeler/issues/2436)) ([291a060](https://github.com/Miragon/bpmn-modeler/commit/291a060fc94452031a31e65a16992404f08fb91c))
* **bpmn-modeler:** keep both diff panes on the same subprocess plane ([#2443](https://github.com/Miragon/bpmn-modeler/issues/2443)) ([378c141](https://github.com/Miragon/bpmn-modeler/commit/378c14146a519295c3ef3327a613513f75fc3fea))
* **bpmn-modeler:** publish the surface checks hosts duck-type ([#2420](https://github.com/Miragon/bpmn-modeler/issues/2420)) ([0109615](https://github.com/Miragon/bpmn-modeler/commit/01096152c1e9b00affcedd63751abfeb4c7af5bd))
* **bpmn-modeler:** restyle the diff view after Diagit's diff panel ([#2442](https://github.com/Miragon/bpmn-modeler/issues/2442)) ([c4f0e69](https://github.com/Miragon/bpmn-modeler/commit/c4f0e6970915672dc882d39dc6d5d791c1d24165))
* **bpmn-webview:** open an element's XML changes from the diff pane's context pad ([#2462](https://github.com/Miragon/bpmn-modeler/issues/2462)) ([ff660b7](https://github.com/Miragon/bpmn-modeler/commit/ff660b73ce7af4e04849367432ec2db744d6c253))
* **model-navigation:** open and preview a start event's linked form ([#2460](https://github.com/Miragon/bpmn-modeler/issues/2460)) ([f1dd92f](https://github.com/Miragon/bpmn-modeler/commit/f1dd92fd03507d0508cadf0e4c413e85bb5b4fac))


### 🐞 Bug Fixes

* **append-menu:** one rule for what counts as a template popup entry ([#2425](https://github.com/Miragon/bpmn-modeler/issues/2425)) ([59f7b92](https://github.com/Miragon/bpmn-modeler/commit/59f7b928a033974f539fb53cca5e6a91d51c6009))


### 🔨 Refactoring

* **dmn-modeler:** keep the diff viewer out of the published types ([#2432](https://github.com/Miragon/bpmn-modeler/issues/2432)) ([b26b0df](https://github.com/Miragon/bpmn-modeler/commit/b26b0dfacdc1556d6063f61a383acd13c3302bd3))
* **model-navigation:** map an element to its reference kind once ([#2429](https://github.com/Miragon/bpmn-modeler/issues/2429)) ([a33b4c4](https://github.com/Miragon/bpmn-modeler/commit/a33b4c42f419a4410ef2d09fc58de6a7998fb38c))
* **modeler-bridge:** split protocol descriptor fixtures by feature ([#2412](https://github.com/Miragon/bpmn-modeler/issues/2412)) ([fb032ba](https://github.com/Miragon/bpmn-modeler/commit/fb032baa74f2e81a4ef6e301c4ffb81c2dd839c5))
* **modeler-core:** track open script tabs in a core domain model ([#2414](https://github.com/Miragon/bpmn-modeler/issues/2414)) ([3c72089](https://github.com/Miragon/bpmn-modeler/commit/3c720897707e6e056afbbee686a84e79861a71fe))
* **modeler-types:** decide once whether a document is blank ([#2410](https://github.com/Miragon/bpmn-modeler/issues/2410)) ([b382775](https://github.com/Miragon/bpmn-modeler/commit/b382775c4d87aab8bd4391c1a104ea0850c06e4c))
* **modeler-types:** render both diff legends from one component ([#2426](https://github.com/Miragon/bpmn-modeler/issues/2426)) ([d651f17](https://github.com/Miragon/bpmn-modeler/commit/d651f175559bf5c6968c311169a70efe1387676a))
* **shared:** build the properties-panel chrome once for every editor page ([#2435](https://github.com/Miragon/bpmn-modeler/issues/2435)) ([bc04fd8](https://github.com/Miragon/bpmn-modeler/commit/bc04fd85038752abe4136a7d9b95e33b12ee63d7))
* **shared:** give the flush reply table one home across hosts ([#2416](https://github.com/Miragon/bpmn-modeler/issues/2416)) ([cc45e75](https://github.com/Miragon/bpmn-modeler/commit/cc45e753497c67efc6dfd6a02806c90e9be5f3da))


### 📔 Documentation

* **adr:** trim and re-split the architecture decision records ([#2315](https://github.com/Miragon/bpmn-modeler/issues/2315)) ([5050def](https://github.com/Miragon/bpmn-modeler/commit/5050def57121ce86b4106bc3af64476ed5a5f737))


### 🛠️ Misc

* **architecture-testing:** allow only types in a port/ file ([#2403](https://github.com/Miragon/bpmn-modeler/issues/2403)) ([4a53aad](https://github.com/Miragon/bpmn-modeler/commit/4a53aadca2fde8d62402d196a8f5d8e74e4ce30d))
* **bpmn-i18n-extras:** give key normalization and harvests one home ([#2421](https://github.com/Miragon/bpmn-modeler/issues/2421)) ([4605cf4](https://github.com/Miragon/bpmn-modeler/commit/4605cf49b056c00286bdc1c27dc467e58bb1c59c))
* **build:** share one vite preset across the modeler bundles ([#2437](https://github.com/Miragon/bpmn-modeler/issues/2437)) ([97d5991](https://github.com/Miragon/bpmn-modeler/commit/97d5991faf8805485831bc2f6b63ecfd91a09d15))
* **ci:** check that the files a spec reads are in its vitest target paths ([#2405](https://github.com/Miragon/bpmn-modeler/issues/2405)) ([349a4bd](https://github.com/Miragon/bpmn-modeler/commit/349a4bd9784465c10e827e430c09de05ebd099f0))
* **intellij-plugin:** pin the Kotlin half of the RPC contracts ([#2392](https://github.com/Miragon/bpmn-modeler/issues/2392)) ([af28ecc](https://github.com/Miragon/bpmn-modeler/commit/af28ecc986966c75d62216de9720de24d3167c7d))
* **orca-plugin:** move to @miragon/modeler-shell 0.14.1 and its smaller Orca smoke ([#2376](https://github.com/Miragon/bpmn-modeler/issues/2376)) ([2158247](https://github.com/Miragon/bpmn-modeler/commit/2158247cdf7a8a54bd1493f956ebb12d8c0fd721))
* **repo-checks:** check each host's webview list against its build ([#2404](https://github.com/Miragon/bpmn-modeler/issues/2404)) ([1d15a07](https://github.com/Miragon/bpmn-modeler/commit/1d15a070a7c88755b397be1e80335f3e726f4f8a))
* **repo-checks:** let contract-suites see adapters without implements ([#2386](https://github.com/Miragon/bpmn-modeler/issues/2386)) ([c001a82](https://github.com/Miragon/bpmn-modeler/commit/c001a82f4e26e80f67566b440ef9863c199d8127))
* **repo-checks:** measure a branch as one squashed change ([#2387](https://github.com/Miragon/bpmn-modeler/issues/2387)) ([6a37988](https://github.com/Miragon/bpmn-modeler/commit/6a37988a70839c1a1c711c67af53b8f3f193f642))
* **repo-checks:** name the type pin and the known misses in repeated-value-sets ([#2383](https://github.com/Miragon/bpmn-modeler/issues/2383)) ([2ccec8a](https://github.com/Miragon/bpmn-modeler/commit/2ccec8ac34087522a8b2014c590873e49e6db63a))
* **repo-checks:** replace the name reads the audit found ([#2391](https://github.com/Miragon/bpmn-modeler/issues/2391)) ([ff600eb](https://github.com/Miragon/bpmn-modeler/commit/ff600eb8e20f89493e57b57ea566613caf58700b))
* **repo-checks:** show grown files and hide two functions in the fitness comment ([#2385](https://github.com/Miragon/bpmn-modeler/issues/2385)) ([18461dd](https://github.com/Miragon/bpmn-modeler/commit/18461ddee078391ae450b65dc5a2bd5753f53ebe))
* **repo-checks:** stop host-text from reading markup and require texts ([#2384](https://github.com/Miragon/bpmn-modeler/issues/2384)) ([2f7ea36](https://github.com/Miragon/bpmn-modeler/commit/2f7ea36880343d38d2b9ac82a5e876ed3ff71a32))
* **repo-checks:** tidy the contract-suite docs and specs ([#2388](https://github.com/Miragon/bpmn-modeler/issues/2388)) ([a13d313](https://github.com/Miragon/bpmn-modeler/commit/a13d313f318158d940d23d06fa971482dcb9b3b9))
* update Camunda engine versions ([#2259](https://github.com/Miragon/bpmn-modeler/issues/2259)) ([dce4c12](https://github.com/Miragon/bpmn-modeler/commit/dce4c128128f30f9100abddb42834a537a97476b))

## [1.8.1](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.8.0...bpmn-modeler-v1.8.1) (2026-11-12)


### 🛠️ Misc

* **orca-plugin:** run the Orca smoke on Miragon/orca-modelers' shared Orca runtime ([#2369](https://github.com/Miragon/bpmn-modeler/issues/2369)) ([862b8a0](https://github.com/Miragon/bpmn-modeler/commit/862b8a02ff146857a91bf6d6706fbca7d02199f6))
* **orca-plugin:** take setup-orca and publish-plugin from Miragon/orca-plugin-kit ([#2375](https://github.com/Miragon/bpmn-modeler/issues/2375)) ([808c58c](https://github.com/Miragon/bpmn-modeler/commit/808c58c82ff379161b43a99d2d2011ea089088ba))

## [1.8.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.7.0...bpmn-modeler-v1.8.0) (2026-11-12)


### 🎉 New Features

* **add-ons-webview:** render the add-on catalog in a host-neutral webview ([#2308](https://github.com/Miragon/bpmn-modeler/issues/2308)) ([aace17c](https://github.com/Miragon/bpmn-modeler/commit/aace17c9d9ed6755da15cfd9413c34fe76e2f3d5))
* **add-ons-webview:** show add-ons as a searchable list with a detail pane ([#2327](https://github.com/Miragon/bpmn-modeler/issues/2327)) ([f7fad7c](https://github.com/Miragon/bpmn-modeler/commit/f7fad7c11e646e1d35726fe5fb7df0d8ba7c1479))
* **bpmn-modeler:** keep hidden element templates out of new choices ([#2301](https://github.com/Miragon/bpmn-modeler/issues/2301)) ([2d6033d](https://github.com/Miragon/bpmn-modeler/commit/2d6033db9d53fcd541d0c4c01c16056ea55b1906))
* call the artifacts view add-ons ([#2326](https://github.com/Miragon/bpmn-modeler/issues/2326)) ([1e2f3a6](https://github.com/Miragon/bpmn-modeler/commit/1e2f3a6fd73cd5598642ede3fd9c66bbe6aa684a))
* **dmn-diff:** show DMN changes in a visual diff of DRD and decision tables ([#2359](https://github.com/Miragon/bpmn-modeler/issues/2359)) ([e66b46d](https://github.com/Miragon/bpmn-modeler/commit/e66b46d056f5c72b87a81152182a695249dc9937))
* fit the diagram to the view from a canvas button ([#2343](https://github.com/Miragon/bpmn-modeler/issues/2343)) ([00da896](https://github.com/Miragon/bpmn-modeler/commit/00da8960e5bbdf0cf0c5fd9c8518ff3495aa5775))
* **intellij-plugin:** manage add-ons in the artifacts tab of the bpmn modeler tool window ([#2310](https://github.com/Miragon/bpmn-modeler/issues/2310)) ([e3d0b8c](https://github.com/Miragon/bpmn-modeler/commit/e3d0b8cd32b4e831747c228b7fce828ab295f172))
* **modeler-core:** add form engine and shared language selection ([#2341](https://github.com/Miragon/bpmn-modeler/issues/2341)) ([c28a403](https://github.com/Miragon/bpmn-modeler/commit/c28a403a9b3e887169b9773062a2da0889604525))
* **modeler-core:** allow workspace code per repository and add-on ([#2358](https://github.com/Miragon/bpmn-modeler/issues/2358)) ([192d740](https://github.com/Miragon/bpmn-modeler/commit/192d74074fb05ffd5f675fb12bb93e15b688fd32))
* **modeler-core:** list element templates and marketplaces in the add-on catalog ([#2296](https://github.com/Miragon/bpmn-modeler/issues/2296)) ([d7dd275](https://github.com/Miragon/bpmn-modeler/commit/d7dd275bf80964d3292f3e8d7a733475ee0a745a))
* replace the canvas focus reticle with a focus ring ([#2342](https://github.com/Miragon/bpmn-modeler/issues/2342)) ([3f64891](https://github.com/Miragon/bpmn-modeler/commit/3f648910c76288ec018eaa25a2d9743ca7b33f42))
* show the canvas keyboard focus as a dot on the fit button ([#2362](https://github.com/Miragon/bpmn-modeler/issues/2362)) ([0f56772](https://github.com/Miragon/bpmn-modeler/commit/0f567728f53e88561a6d28de68d18207ff94a9d3))
* **vscode-plugin:** show the artifacts view in the bpmn modeler container ([#2309](https://github.com/Miragon/bpmn-modeler/issues/2309)) ([e50109a](https://github.com/Miragon/bpmn-modeler/commit/e50109a5465998ddb7eb621ab5304336b3beeb51))


### 🐞 Bug Fixes

* **element-template-chooser:** preview the first choice of a required dropdown ([#2351](https://github.com/Miragon/bpmn-modeler/issues/2351)) ([64a5abf](https://github.com/Miragon/bpmn-modeler/commit/64a5abf279e11ad73542d387e522ac35bc55751f))
* **element-template-chooser:** show Boolean and Number values in the previews ([#2357](https://github.com/Miragon/bpmn-modeler/issues/2357)) ([7095db6](https://github.com/Miragon/bpmn-modeler/commit/7095db6cd6331226dd588c73364bc2591f34e854))
* **standalone:** show the current title and icon of a restored plugin view container ([#2333](https://github.com/Miragon/bpmn-modeler/issues/2333)) ([ea776c9](https://github.com/Miragon/bpmn-modeler/commit/ea776c932f5eb0875740d401a72bcd248e6b5499))


### 📔 Documentation

* rewrite READMEs for users, move package reference to the docs ([#2331](https://github.com/Miragon/bpmn-modeler/issues/2331)) ([6177741](https://github.com/Miragon/bpmn-modeler/commit/6177741ca798c7c86da068cabb1e4802cb187e6a))


### 🛠️ Misc

* **brand:** bring the repo onto miragon-brand 1.32.0 ([#2332](https://github.com/Miragon/bpmn-modeler/issues/2332)) ([e3dc726](https://github.com/Miragon/bpmn-modeler/commit/e3dc726be4e5c8fbf2fca11706a7f595eef563cd))
* **deps:** bump the bpmn-io group except @bpmn-io/properties-panel ([#2123](https://github.com/Miragon/bpmn-modeler/issues/2123)) ([4a03893](https://github.com/Miragon/bpmn-modeler/commit/4a0389337341a562ed9e2b366df1e175c7adf5cb))
* **deps:** bump the bpmnlint group across 1 directory with 2 updates ([#2311](https://github.com/Miragon/bpmn-modeler/issues/2311)) ([8ff96a5](https://github.com/Miragon/bpmn-modeler/commit/8ff96a53b0123fe36728ec973f45c0ce1297fe0b))
* **deps:** bump the npm-minor-patch group across 1 directory with 24 updates ([#2334](https://github.com/Miragon/bpmn-modeler/issues/2334)) ([0f3f59d](https://github.com/Miragon/bpmn-modeler/commit/0f3f59db46031a56defb0a48e839c50de4f17a00))
* **vscode-plugin:** publish with vsce 4.1.0 for the final oidc token exchange ([#2288](https://github.com/Miragon/bpmn-modeler/issues/2288)) ([e389733](https://github.com/Miragon/bpmn-modeler/commit/e389733ae34dcc327f50ae1d2c146408eace4a9f))

## [1.7.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.6.0...bpmn-modeler-v1.7.0) (2026-11-09)


### 🎉 New Features

* **modeler-core:** load approved workspace bpmn-js plugins in VS Code ([#2251](https://github.com/Miragon/bpmn-modeler/issues/2251)) ([5457858](https://github.com/Miragon/bpmn-modeler/commit/5457858becea52d1c51e4bdfd3597c29df362da6))


### 🛠️ Misc

* release main ([#2261](https://github.com/Miragon/bpmn-modeler/issues/2261)) ([4ee79a5](https://github.com/Miragon/bpmn-modeler/commit/4ee79a5f1f049f7df13d0aecea1aa49fe2f31f9e))

## [1.6.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.5.0...bpmn-modeler-v1.6.0) (2026-11-08)


### 🎉 New Features

* **orca-plugin:** open .bpmn and .dmn files in Orca ([#2210](https://github.com/Miragon/bpmn-modeler/issues/2210)) ([b7d4773](https://github.com/Miragon/bpmn-modeler/commit/b7d4773f0aa9e80d757a87b8ed613a923e2d7db0))


### 🐞 Bug Fixes

* **bpmn-modeler:** fit a diagram with the same gap to the palette as to the right edge ([#2255](https://github.com/Miragon/bpmn-modeler/issues/2255)) ([b691b66](https://github.com/Miragon/bpmn-modeler/commit/b691b66e0557a4011537c1a1ef9c674d828a2c93))
* **bpmn-modeler:** keep the mode chip beside the token simulation toggle when the toggle grows ([#2258](https://github.com/Miragon/bpmn-modeler/issues/2258)) ([2e8ec37](https://github.com/Miragon/bpmn-modeler/commit/2e8ec37ff1621bdcfa9335146041532c894d7eca))


### 🔨 Refactoring

* **bpmn-i18n-extras:** import overlay languages from their home ([#2173](https://github.com/Miragon/bpmn-modeler/issues/2173)) ([db05439](https://github.com/Miragon/bpmn-modeler/commit/db05439d357636b49d8eddae17271efbc3da6073))
* **bpmn-webview:** move every file into its role folder ([#2181](https://github.com/Miragon/bpmn-modeler/issues/2181)) ([79c0268](https://github.com/Miragon/bpmn-modeler/commit/79c0268ad805d771ba5c33e69a75e830e1350e69))
* **element-template-builder:** move every file into its role folder ([#2179](https://github.com/Miragon/bpmn-modeler/issues/2179)) ([e372dfc](https://github.com/Miragon/bpmn-modeler/commit/e372dfcbb6e82f571472dfdc60cf62c54879387f))
* import respelled value sets from their home ([#2203](https://github.com/Miragon/bpmn-modeler/issues/2203)) ([0a2785e](https://github.com/Miragon/bpmn-modeler/commit/0a2785ea9b3ac2a1db286bbbed8fee8a7b0cf945))
* **modeler-bridge:** take the ignored watch folders from the core ([#2202](https://github.com/Miragon/bpmn-modeler/issues/2202)) ([ac62f49](https://github.com/Miragon/bpmn-modeler/commit/ac62f49efdc6853da91271be8a92abba7919cd8b))
* **modeler-core:** give the colour themes and engines one home ([#2207](https://github.com/Miragon/bpmn-modeler/issues/2207)) ([7f49d8b](https://github.com/Miragon/bpmn-modeler/commit/7f49d8b17b34ecc2541289c277056b355fec3bd6))
* **modeler-types:** compare a surface mode only in its home ([#2178](https://github.com/Miragon/bpmn-modeler/issues/2178)) ([ec9a562](https://github.com/Miragon/bpmn-modeler/commit/ec9a562d6e523279960a727efb73731c5b6b67e5))
* **modeler-types:** give ReferenceKind decisions one home ([#2174](https://github.com/Miragon/bpmn-modeler/issues/2174)) ([f9f2a0e](https://github.com/Miragon/bpmn-modeler/commit/f9f2a0e86525a253d9241743070e9c8f3b8895cd))
* **theme:** give the theme modes one home in modeler-types ([#2171](https://github.com/Miragon/bpmn-modeler/issues/2171)) ([ba79907](https://github.com/Miragon/bpmn-modeler/commit/ba79907c504b47522ce5227e41871466f5d6ce6f))
* **webviews:** move three webviews into their role folders ([#2180](https://github.com/Miragon/bpmn-modeler/issues/2180)) ([72c4e69](https://github.com/Miragon/bpmn-modeler/commit/72c4e6963c676ccc18e8f6343343fddd99e75f17))


### 📔 Documentation

* correct stale dark-theme comments and the npm surface sentence ([#2204](https://github.com/Miragon/bpmn-modeler/issues/2204)) ([af795aa](https://github.com/Miragon/bpmn-modeler/commit/af795aa22a2c4eb494d69aa5c22ff41d6345ef2a))
* make the store images with the product-shots skill and rewrite the store READMEs ([#2254](https://github.com/Miragon/bpmn-modeler/issues/2254)) ([4eb590a](https://github.com/Miragon/bpmn-modeler/commit/4eb590a154b892e19ce9d6f1e06e7b25555d65dd))
* write each README for one reader, its users or its developers ([#2253](https://github.com/Miragon/bpmn-modeler/issues/2253)) ([3d28322](https://github.com/Miragon/bpmn-modeler/commit/3d28322c3ad26e0038fb88fc90f3dd44dc4a1417))


### 🛠️ Misc

* **agents:** add an architecture review skill over the fitness report ([#2191](https://github.com/Miragon/bpmn-modeler/issues/2191)) ([b96d02b](https://github.com/Miragon/bpmn-modeler/commit/b96d02bd26e6122e007d1fc7b627ebcc56b7d6c3))
* **ci:** show the fitness report's changes on every pull request ([#2239](https://github.com/Miragon/bpmn-modeler/issues/2239)) ([7fc3223](https://github.com/Miragon/bpmn-modeler/commit/7fc3223c216cb7899400b2e71e4faf12c2939e4b))
* **intellij-plugin:** pin the default modes to the surface modes ([#2177](https://github.com/Miragon/bpmn-modeler/issues/2177)) ([180b8cc](https://github.com/Miragon/bpmn-modeler/commit/180b8cc20d6235eb06c525d8f5baa8c0152cfb12))
* **modeler-core:** add a settings contract suite for every host ([#2193](https://github.com/Miragon/bpmn-modeler/issues/2193)) ([f960ce4](https://github.com/Miragon/bpmn-modeler/commit/f960ce4c9a2dcf6ea6ec8eaa23da15f8a3fcc7de))
* release main ([#2160](https://github.com/Miragon/bpmn-modeler/issues/2160)) ([334c941](https://github.com/Miragon/bpmn-modeler/commit/334c941b9cb7b370954e7cb849f10675a6c72f07))
* **repo-checks:** correct the limits four fitness functions declare ([#2196](https://github.com/Miragon/bpmn-modeler/issues/2196)) ([dbbc0a8](https://github.com/Miragon/bpmn-modeler/commit/dbbc0a828d282c0546ff571a43135c7e5fe92365))
* **repo-checks:** follow renames before marking the report delta ([#2205](https://github.com/Miragon/bpmn-modeler/issues/2205)) ([fea3094](https://github.com/Miragon/bpmn-modeler/commit/fea309408463594f559941e6ff1229e5a100a4db))
* **repo-checks:** leave barrels out of the hotspot ranking ([#2206](https://github.com/Miragon/bpmn-modeler/issues/2206)) ([cc050a7](https://github.com/Miragon/bpmn-modeler/commit/cc050a73aadb2be33699d07a9cc2ec32653fc3e3))
* **repo-checks:** report a PR that changes a file without its usual partner ([#2166](https://github.com/Miragon/bpmn-modeler/issues/2166)) ([8d75923](https://github.com/Miragon/bpmn-modeler/commit/8d75923bea6f5b8150b24fce02c6c53b0a7ed436))
* **repo-checks:** report ports whose adapters run no contract suite ([#2176](https://github.com/Miragon/bpmn-modeler/issues/2176)) ([d462811](https://github.com/Miragon/bpmn-modeler/commit/d46281175abae51a131436915b722c178f475a60))
* **repo-checks:** report size, complexity and hotspots per file ([#2163](https://github.com/Miragon/bpmn-modeler/issues/2163)) ([eea336e](https://github.com/Miragon/bpmn-modeler/commit/eea336eb1c9602b19994caed80cf3a235a54f1a0))
* **repo-checks:** report the mutation score per context as a trend ([#2164](https://github.com/Miragon/bpmn-modeler/issues/2164)) ([f9560b0](https://github.com/Miragon/bpmn-modeler/commit/f9560b0abf086e612b37ae08b446b034f20004e5))
* **repo-checks:** report user-visible text built in host code ([#2169](https://github.com/Miragon/bpmn-modeler/issues/2169)) ([cd48f2c](https://github.com/Miragon/bpmn-modeler/commit/cd48f2cd8699cb195f391f7bcafdd808efa81402))
* **repo-checks:** report user-visible text built in Kotlin host code ([#2175](https://github.com/Miragon/bpmn-modeler/issues/2175)) ([98ae201](https://github.com/Miragon/bpmn-modeler/commit/98ae201d96a0cb2c643148aa639f640fe1a57227))
* **repo-checks:** trend declared finding values across stored snapshots ([#2162](https://github.com/Miragon/bpmn-modeler/issues/2162)) ([3e63394](https://github.com/Miragon/bpmn-modeler/commit/3e63394e7e298a717663e7fc598a966b9e6f2a79))

## [1.5.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.4.0...bpmn-modeler-v1.5.0) (2026-11-04)


### 🎉 New Features

* **bpmn-webview:** preview forms linked to user tasks ([#1929](https://github.com/Miragon/bpmn-modeler/issues/1929)) ([52ec1dd](https://github.com/Miragon/bpmn-modeler/commit/52ec1dd1f224a6eb9fd99a006bccc86383594398))
* **editor:** edit element templates in a graphical builder ([#2047](https://github.com/Miragon/bpmn-modeler/issues/2047)) ([cda8154](https://github.com/Miragon/bpmn-modeler/commit/cda8154423447e2ab21d7e173f01eca17d113b98))
* **editor:** preview element templates beside their JSON ([#2028](https://github.com/Miragon/bpmn-modeler/issues/2028)) ([be6babb](https://github.com/Miragon/bpmn-modeler/commit/be6babb12c2463e10ed311bc726618eda839bf72))
* **modeler-core:** configure automatic form preview ([#2146](https://github.com/Miragon/bpmn-modeler/issues/2146)) ([210c621](https://github.com/Miragon/bpmn-modeler/commit/210c6212e74365579d127fa1972a44204f4f783a))


### 🐞 Bug Fixes

* **model-navigation:** resolve qname calledElement to its namespace ([#2156](https://github.com/Miragon/bpmn-modeler/issues/2156)) ([22adf90](https://github.com/Miragon/bpmn-modeler/commit/22adf90d50814211754b118bef634d13c1dc23f4))


### 🔨 Refactoring

* **modeler-bridge:** move every file into its role folder ([#2141](https://github.com/Miragon/bpmn-modeler/issues/2141)) ([ad3bc35](https://github.com/Miragon/bpmn-modeler/commit/ad3bc35974372990b04aed653a11b48c59a42ec6))
* **modeler-core:** move every file into its role folder ([#2139](https://github.com/Miragon/bpmn-modeler/issues/2139)) ([2af0dd7](https://github.com/Miragon/bpmn-modeler/commit/2af0dd7d4ef27c9ca497ab0e2711af58ec936fb9))
* **vscode-plugin:** move every file into its role folder ([#2140](https://github.com/Miragon/bpmn-modeler/issues/2140)) ([f08fb08](https://github.com/Miragon/bpmn-modeler/commit/f08fb08a749e6aaea1241082c614a39cd877c44c))


### 🛠️ Misc

* **architecture-testing:** add the role folders and one rule set per workspace kind ([#2138](https://github.com/Miragon/bpmn-modeler/issues/2138)) ([12ff0d9](https://github.com/Miragon/bpmn-modeler/commit/12ff0d9db708da7289457d545cee116f3a6795ba))
* **bpmn-modeler:** read folders instead of file names in the package architecture spec ([#2142](https://github.com/Miragon/bpmn-modeler/issues/2142)) ([b83cb6b](https://github.com/Miragon/bpmn-modeler/commit/b83cb6b0e79fe1aa8059c72738b120d22397e846))
* **deps:** bump @miragon/bpmnlint-plugin-rules from 0.15.0 to 0.19.0 in the bpmnlint group ([#2148](https://github.com/Miragon/bpmn-modeler/issues/2148)) ([5c3e622](https://github.com/Miragon/bpmn-modeler/commit/5c3e622753538b693e8c7d5438ecd3ec625e98ba))
* **eslint:** compare a guarded domain value only in its home, engine first ([#2133](https://github.com/Miragon/bpmn-modeler/issues/2133)) ([7d0ba86](https://github.com/Miragon/bpmn-modeler/commit/7d0ba862887c2f259df0223ab84ae37d41097e21))
* **repo-checks:** add the fitness function report with delta and history ([#2128](https://github.com/Miragon/bpmn-modeler/issues/2128)) ([b82d0cf](https://github.com/Miragon/bpmn-modeler/commit/b82d0cf9d80e4b63a241f44e06f3637119576259))
* **repo-checks:** report code outside its role folder ([#2152](https://github.com/Miragon/bpmn-modeler/issues/2152)) ([bed5599](https://github.com/Miragon/bpmn-modeler/commit/bed5599f0fb3e718e10a3f4b6d5d0cf2f3582132))
* **repo-checks:** report file pairs that change together without an import ([#2151](https://github.com/Miragon/bpmn-modeler/issues/2151)) ([03b3189](https://github.com/Miragon/bpmn-modeler/commit/03b31896a104500bb3c9f249fd820c4f1b8a51ce))
* **repo-checks:** report value sets written in two or more files ([#2155](https://github.com/Miragon/bpmn-modeler/issues/2155)) ([443f6d3](https://github.com/Miragon/bpmn-modeler/commit/443f6d37f8e3147fbf4b2c83df059bdd732433cd))
* **repo-checks:** require every command a webview constructs to be on a surface list ([#2134](https://github.com/Miragon/bpmn-modeler/issues/2134)) ([cd1eb44](https://github.com/Miragon/bpmn-modeler/commit/cd1eb44df51ee505aac40a743b555b3c22dd02d7))

## [1.4.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.3.0...bpmn-modeler-v1.4.0) (2026-11-01)


### 🎉 New Features

* **append-menu:** show element descriptions and match search keywords ([#1761](https://github.com/Miragon/bpmn-modeler/issues/1761)) ([7c7a424](https://github.com/Miragon/bpmn-modeler/commit/7c7a424c39e4eebadd217734589b8deaff5a2725))
* **bpmn-modeler:** publish command-stack and format subscriptions ([#2042](https://github.com/Miragon/bpmn-modeler/issues/2042)) ([d86ef79](https://github.com/Miragon/bpmn-modeler/commit/d86ef793f230394821a38633e691502791007aba))
* **bpmn-modeler:** replace camunda-bpmn-js popup-menu features with our own ([#1777](https://github.com/Miragon/bpmn-modeler/issues/1777)) ([2adc83c](https://github.com/Miragon/bpmn-modeler/commit/2adc83c2e699cf8d28381235887ebebe355efd1d))
* **bpmn-modeler:** translate popup-menu search keywords ([#1781](https://github.com/Miragon/bpmn-modeler/issues/1781)) ([cae0009](https://github.com/Miragon/bpmn-modeler/commit/cae000979c1e85521890089f0d2e286f789d5bcb))
* **bpmn-modeler:** update favourite elements on a live surface ([#1743](https://github.com/Miragon/bpmn-modeler/issues/1743)) ([f1103b1](https://github.com/Miragon/bpmn-modeler/commit/f1103b1d765d172ebd7ba54093518dfdfd4bfd39))


### 🐞 Bug Fixes

* **append-menu:** map palette entries to bpmn types through a catalog ([#1723](https://github.com/Miragon/bpmn-modeler/issues/1723)) ([2e0509f](https://github.com/Miragon/bpmn-modeler/commit/2e0509f30f070414037f31f7f0bfc2e10043c8a3))
* **append-menu:** prefer the most specific type for a translated pick ([#1702](https://github.com/Miragon/bpmn-modeler/issues/1702)) ([2e0509f](https://github.com/Miragon/bpmn-modeler/commit/2e0509f30f070414037f31f7f0bfc2e10043c8a3))
* **bpmn-clipboard:** keep text field copies from carrying stale elements ([#1696](https://github.com/Miragon/bpmn-modeler/issues/1696)) ([c5943c5](https://github.com/Miragon/bpmn-modeler/commit/c5943c540ed1d50c4b8b8305f1d22b850915ab5e))
* **bpmn-diff:** step to boundary events next to their host activity ([#1749](https://github.com/Miragon/bpmn-modeler/issues/1749)) ([0003cbb](https://github.com/Miragon/bpmn-modeler/commit/0003cbbed4b7ddde14696b2b5c569095a977a3c1))
* **bpmn-diff:** walk an embedded sub-process when the stepper reaches it ([#1748](https://github.com/Miragon/bpmn-modeler/issues/1748)) ([12c5e02](https://github.com/Miragon/bpmn-modeler/commit/12c5e026f72db97d8e49c52eef057629d2490474))
* **bpmn-modeler:** arm the initial viewport fit on modeler imports ([#1741](https://github.com/Miragon/bpmn-modeler/issues/1741)) ([18ef8a6](https://github.com/Miragon/bpmn-modeler/commit/18ef8a6de5493bd87521176229e28df5b3b2de23))
* **bpmn-modeler:** export CleanupStatus from the root entry and /design ([#2061](https://github.com/Miragon/bpmn-modeler/issues/2061)) ([8e3efca](https://github.com/Miragon/bpmn-modeler/commit/8e3efca7a6a46016ba14e3e523580427412b86d0))
* **bpmn-modeler:** export the layout outcome types from /design ([#2045](https://github.com/Miragon/bpmn-modeler/issues/2045)) ([76e2ea6](https://github.com/Miragon/bpmn-modeler/commit/76e2ea6022da080d61bc2e9ddb6d3e427a5f5e9e))
* **bpmn-modeler:** flush panel input on save and read the bound engine ([#2064](https://github.com/Miragon/bpmn-modeler/issues/2064)) ([33c466b](https://github.com/Miragon/bpmn-modeler/commit/33c466be90e40c05cffd9449e498fbb71ffd1633))
* **bpmn-modeler:** import plugin css at the pinned versions ([#1675](https://github.com/Miragon/bpmn-modeler/issues/1675)) ([b0c2e84](https://github.com/Miragon/bpmn-modeler/commit/b0c2e84c991e86100d9f81b3044f93dbc1cc380e))
* **bpmn-modeler:** keep theme in step across destroy and mode switches ([#1734](https://github.com/Miragon/bpmn-modeler/issues/1734)) ([6fb3ba9](https://github.com/Miragon/bpmn-modeler/commit/6fb3ba91f490f0c7e065cdf63d585a2d7d7971bd))
* **bpmn-modeler:** readable popup-menu highlight and search in dark theme ([#1779](https://github.com/Miragon/bpmn-modeler/issues/1779)) ([ca854b4](https://github.com/Miragon/bpmn-modeler/commit/ca854b445681ef05ecabcc90cc7dbcda704a2633))
* **bpmn-modeler:** route ignored lint push warnings through onWarning ([#1735](https://github.com/Miragon/bpmn-modeler/issues/1735)) ([f315dab](https://github.com/Miragon/bpmn-modeler/commit/f315dabaab1e20b1928cd5e4e6255b44017ca54c))
* **element-template-chooser:** show "1 property" for a single template property ([#1794](https://github.com/Miragon/bpmn-modeler/issues/1794)) ([abfa4ee](https://github.com/Miragon/bpmn-modeler/commit/abfa4eeca4487745b62d94fc1badc8d3ba8e4d41))
* **element-template-chooser:** show only the type field as task type ([#1701](https://github.com/Miragon/bpmn-modeler/issues/1701)) ([f4be0c6](https://github.com/Miragon/bpmn-modeler/commit/f4be0c6bbe3d72a82650bc08a9d7841337d40c45))
* **i18n:** offer every shipped language in the language settings ([#2006](https://github.com/Miragon/bpmn-modeler/issues/2006)) ([bf9de92](https://github.com/Miragon/bpmn-modeler/commit/bf9de9200c062a70c666d9acc603ca1861fcebc0))
* **inline-scripting:** close script tabs whose task changed while hidden ([#1737](https://github.com/Miragon/bpmn-modeler/issues/1737)) ([81f43e4](https://github.com/Miragon/bpmn-modeler/commit/81f43e47633ec19d18b9bb8ee98a7a0a77bbe581))
* **inline-scripting:** read a script task's format from the attribute the format write targets ([#1838](https://github.com/Miragon/bpmn-modeler/issues/1838)) ([fa79f03](https://github.com/Miragon/bpmn-modeler/commit/fa79f03a853f6ca57906e95cdbd312897e1eb2f4))
* **inline-scripting:** skip script writes to morphed script tasks ([#1703](https://github.com/Miragon/bpmn-modeler/issues/1703)) ([781a2f6](https://github.com/Miragon/bpmn-modeler/commit/781a2f69a539029b20be5d5d2056a2443ecce135))
* **modeler-bridge:** log handler error stacks and show thrown strings ([#1993](https://github.com/Miragon/bpmn-modeler/issues/1993)) ([46cd894](https://github.com/Miragon/bpmn-modeler/commit/46cd894aaaac4f1791d9b8fe5fade82414fb21d4))
* **modeler-core:** read the executable process id under any bpmn prefix ([#1949](https://github.com/Miragon/bpmn-modeler/issues/1949)) ([db53e2e](https://github.com/Miragon/bpmn-modeler/commit/db53e2e78cfef7c47375c7f7dd53a545569dfee9))
* **modeler-core:** skip host script write-back to morphed script tasks ([#1726](https://github.com/Miragon/bpmn-modeler/issues/1726)) ([3c36f22](https://github.com/Miragon/bpmn-modeler/commit/3c36f22e384f9677daa7ecf56b8a096a4177d1fe))
* **modeler-core:** stop migration from stamping duplicate execution-platform attributes ([#1862](https://github.com/Miragon/bpmn-modeler/issues/1862)) ([18c157a](https://github.com/Miragon/bpmn-modeler/commit/18c157a46906822c2ab09df5be27926ee9a8fb4f))
* **modeler-types:** flush pending edits before a save or a mode switch ([#2114](https://github.com/Miragon/bpmn-modeler/issues/2114)) ([a7eb551](https://github.com/Miragon/bpmn-modeler/commit/a7eb55170672bec09ab03dc7386a3b20eccb95b2))
* **modeler-types:** log import warning messages instead of [object Object] ([#1697](https://github.com/Miragon/bpmn-modeler/issues/1697)) ([3929e10](https://github.com/Miragon/bpmn-modeler/commit/3929e10a354e1dd5fe0505562275015792962cf6))
* **modeler-types:** scan xml comments and cdata in document order ([#1970](https://github.com/Miragon/bpmn-modeler/issues/1970)) ([249398c](https://github.com/Miragon/bpmn-modeler/commit/249398cc17d5102ad57844538ad28fda2b0f6c09))


### 🔨 Refactoring

* **bpmn-modeler:** compose c7/c8 modelers on bpmn-js/lib/Modeler ([#1676](https://github.com/Miragon/bpmn-modeler/issues/1676)) ([ab57dd9](https://github.com/Miragon/bpmn-modeler/commit/ab57dd9172f37fa20c349adbf06c87372d71df75))
* **bpmn-modeler:** drop unreachable export and favourites branches ([#1738](https://github.com/Miragon/bpmn-modeler/issues/1738)) ([1983573](https://github.com/Miragon/bpmn-modeler/commit/1983573b33b7ea6b3b73c9f01072d912104d0fb8))
* **bpmn-modeler:** run the lint tier through a pure reducer ([#1904](https://github.com/Miragon/bpmn-modeler/issues/1904)) ([45f6b0e](https://github.com/Miragon/bpmn-modeler/commit/45f6b0eb3fdd26788d44a36c59514877e6c60766))
* **bpmn-modeler:** share surface plumbing across the facades ([#1753](https://github.com/Miragon/bpmn-modeler/issues/1753)) ([f28c022](https://github.com/Miragon/bpmn-modeler/commit/f28c022d891d29e9ecfb291c87e4f03106f6daf0))
* break the import cycles in four workspaces ([#2082](https://github.com/Miragon/bpmn-modeler/issues/2082)) ([1277d20](https://github.com/Miragon/bpmn-modeler/commit/1277d2008f6feb541686ec049651e6ef657de2eb))
* deepen webview session, document sync, protocol and view state ([#1764](https://github.com/Miragon/bpmn-modeler/issues/1764)) ([c6a8407](https://github.com/Miragon/bpmn-modeler/commit/c6a840742cc14b60724e064de8ef353202955c65))
* **modeler-core:** add an in-memory host kit and move specs onto it ([#1773](https://github.com/Miragon/bpmn-modeler/issues/1773)) ([347c937](https://github.com/Miragon/bpmn-modeler/commit/347c9379c1bbea6bc36bf48c2f93d3aa62de6e0b))
* **modeler-core:** move the shared vocabulary into kernel/ ([#1920](https://github.com/Miragon/bpmn-modeler/issues/1920)) ([67fa3d8](https://github.com/Miragon/bpmn-modeler/commit/67fa3d8329e6530cf146dce6cf5d1e437574afe3))
* **modeler-core:** share document sync and surface lifecycles ([#1776](https://github.com/Miragon/bpmn-modeler/issues/1776)) ([f4c099f](https://github.com/Miragon/bpmn-modeler/commit/f4c099fbeef9c8ab0bc09338ad959569bf55614f))
* **modeler-types:** address script surfaces from one table ([#1965](https://github.com/Miragon/bpmn-modeler/issues/1965)) ([9fc28c6](https://github.com/Miragon/bpmn-modeler/commit/9fc28c6d0007c2e37bc34ac31970dd29fb0408cc))
* **modeler-types:** give ReferenceKind one home ([#1966](https://github.com/Miragon/bpmn-modeler/issues/1966)) ([f887739](https://github.com/Miragon/bpmn-modeler/commit/f887739f996c741a8a517a03fa76b35d1dff951e))
* **modeler-types:** move process variables out of the protocol ([#2005](https://github.com/Miragon/bpmn-modeler/issues/2005)) ([3c7f693](https://github.com/Miragon/bpmn-modeler/commit/3c7f6931faddb0cb9f71d5d5cdec995e81d66591))


### 📔 Documentation

* **agents:** keep only rules and pointers in AGENTS.md ([#2096](https://github.com/Miragon/bpmn-modeler/issues/2096)) ([c53e97f](https://github.com/Miragon/bpmn-modeler/commit/c53e97f0e6f48050203a1311a733845e9971116f))
* **bpmn-modeler:** document post-destroy throws and lint no-throw scope ([#1736](https://github.com/Miragon/bpmn-modeler/issues/1736)) ([622cfd2](https://github.com/Miragon/bpmn-modeler/commit/622cfd2a070e206d2045553868677e588b1ddf94))
* **bpmn-modeler:** document yarn berry resolutions for upstream carets ([#1782](https://github.com/Miragon/bpmn-modeler/issues/1782)) ([0246c4d](https://github.com/Miragon/bpmn-modeler/commit/0246c4d2595866a8cb86197ab3ad5e405295267e))
* **bpmn-modeler:** say that subscribing after destroy throws ([#2048](https://github.com/Miragon/bpmn-modeler/issues/2048)) ([8c5109b](https://github.com/Miragon/bpmn-modeler/commit/8c5109ba0100732c71166301962545f66667d837))
* **modeler-core:** fix references after the kernel and editorSession split ([#1933](https://github.com/Miragon/bpmn-modeler/issues/1933)) ([8c809e9](https://github.com/Miragon/bpmn-modeler/commit/8c809e93bdf98b85b3c3f22007c9e0e1d92ab0c6))
* **readme:** replace the preview image with a demo gif ([#1756](https://github.com/Miragon/bpmn-modeler/issues/1756)) ([c9a0ba9](https://github.com/Miragon/bpmn-modeler/commit/c9a0ba9fad38144af0b6e7484deec3205eec8fcd))
* rework the docs site into a compact, picture-led manual ([#1715](https://github.com/Miragon/bpmn-modeler/issues/1715)) ([22f4d0d](https://github.com/Miragon/bpmn-modeler/commit/22f4d0da7864e182f54de0013cfd8b2c524ca059))


### 🛠️ Misc

* **agents:** add a test-first skill and let Claude Code read AGENTS.md directly ([#1837](https://github.com/Miragon/bpmn-modeler/issues/1837)) ([9d1697c](https://github.com/Miragon/bpmn-modeler/commit/9d1697cc9ba918ccc1d6befe019f6cf36b0fd4c4))
* **append-menu:** cover the append menu and element template chooser ([#1693](https://github.com/Miragon/bpmn-modeler/issues/1693)) ([e13eae7](https://github.com/Miragon/bpmn-modeler/commit/e13eae781de9c0759c0bd935fbe9d86091e78fd3))
* **architecture-testing:** add the engine and run the core spec on it ([#2083](https://github.com/Miragon/bpmn-modeler/issues/2083)) ([fcd2ad6](https://github.com/Miragon/bpmn-modeler/commit/fcd2ad6729c569a09d6cae5154a880c79f260178))
* **architecture-testing:** keep the architecture spec under the test timeout on CI ([#2122](https://github.com/Miragon/bpmn-modeler/issues/2122)) ([2f8e905](https://github.com/Miragon/bpmn-modeler/commit/2f8e905b61eea0179f037257e7811747cb372731))
* **architecture-testing:** run the modeler package specs on the engine ([#2085](https://github.com/Miragon/bpmn-modeler/issues/2085)) ([286c9e0](https://github.com/Miragon/bpmn-modeler/commit/286c9e0302f5068bb1bb0e1eed7b02f8236aca02))
* **bpmn-modeler:** cover modeler and designer surfaces and the mode switch ([#1695](https://github.com/Miragon/bpmn-modeler/issues/1695)) ([3ccbfa7](https://github.com/Miragon/bpmn-modeler/commit/3ccbfa7d01ec64bb2bd58d1b3b14a548052b92be))
* **bpmn-modeler:** pin append-menu clamping and panel undo re-renders ([#1879](https://github.com/Miragon/bpmn-modeler/issues/1879)) ([41995d5](https://github.com/Miragon/bpmn-modeler/commit/41995d51bcb93e6db21aa81f1b071909b412aba9))
* **bpmn-modeler:** pin template chooser, make four specs catch no-ops ([#1877](https://github.com/Miragon/bpmn-modeler/issues/1877)) ([eda3d93](https://github.com/Miragon/bpmn-modeler/commit/eda3d93463c003a0c9733eff39a4550e751b6500))
* **bpmn-modeler:** pin that a design edit survives the mode switch ([#1876](https://github.com/Miragon/bpmn-modeler/issues/1876)) ([8092cbd](https://github.com/Miragon/bpmn-modeler/commit/8092cbd54d4a010051a1a70be1583589859bc1b5))
* **bpmn-modeler:** pin the inline-scripting wiring in a real browser ([#1732](https://github.com/Miragon/bpmn-modeler/issues/1732)) ([e24c39d](https://github.com/Miragon/bpmn-modeler/commit/e24c39d1fa3347af9c3bf9212fdf63c8e8ccb767))
* **ci:** accept non-closing issue references in the pr issue gate ([#1705](https://github.com/Miragon/bpmn-modeler/issues/1705)) ([9187a27](https://github.com/Miragon/bpmn-modeler/commit/9187a27f675d4dc92dc9b384c75974560fae0bbf))
* **ci:** gate coverage reports on code changes and enforce thresholds ([#1682](https://github.com/Miragon/bpmn-modeler/issues/1682)) ([e2bf365](https://github.com/Miragon/bpmn-modeler/commit/e2bf3650949daf8d445466ace1eb769a89a87b4f))
* **ci:** raise drifted coverage floors and type-check spec files ([#1796](https://github.com/Miragon/bpmn-modeler/issues/1796)) ([88359d4](https://github.com/Miragon/bpmn-modeler/commit/88359d4ef080929e369a6736134e1cd282f0e17b))
* **ci:** run every vitest workspace from one target registry ([#1687](https://github.com/Miragon/bpmn-modeler/issues/1687)) ([b0c1940](https://github.com/Miragon/bpmn-modeler/commit/b0c19402c84b2a1f496fa20728e97f9a254b8885))
* **ci:** show coverage in the job summary and drop codecov ([#2097](https://github.com/Miragon/bpmn-modeler/issues/2097)) ([fb89b28](https://github.com/Miragon/bpmn-modeler/commit/fb89b28ea2cd10b3e83c1e8146b5c9d8c3e237a1))
* **deps:** bump @bpmn-io/properties-panel from 3.56.1 to 3.57.0 in the bpmn-io group ([#1665](https://github.com/Miragon/bpmn-modeler/issues/1665)) ([00808c7](https://github.com/Miragon/bpmn-modeler/commit/00808c70f667d6eb6848e943ead9d7a2577105ca))
* **deps:** bump @miragon/bpmnlint-plugin-rules from 0.12.0 to 0.12.1 in the bpmnlint group ([#1664](https://github.com/Miragon/bpmn-modeler/issues/1664)) ([7a7772b](https://github.com/Miragon/bpmn-modeler/commit/7a7772bc370d675cd70cd7f9b0812172bd1864e3))
* **deps:** bump @miragon/bpmnlint-plugin-rules from 0.12.1 to 0.13.0 in the bpmnlint group ([#1707](https://github.com/Miragon/bpmn-modeler/issues/1707)) ([64b186f](https://github.com/Miragon/bpmn-modeler/commit/64b186fa9e4e18ad79972f2133e21da9fb31a341))
* **deps:** bump @miragon/bpmnlint-plugin-rules from 0.13.0 to 0.15.0 in the bpmnlint group ([#1922](https://github.com/Miragon/bpmn-modeler/issues/1922)) ([a463873](https://github.com/Miragon/bpmn-modeler/commit/a463873d2a61ee9faea4984e4a618987fcca157d))
* **deps:** bump the npm-minor-patch group across 1 directory with 10 updates ([#1667](https://github.com/Miragon/bpmn-modeler/issues/1667)) ([4fb5db5](https://github.com/Miragon/bpmn-modeler/commit/4fb5db55c3e1f5891598189d720ed292691634ca))
* **deps:** bump the npm-minor-patch group across 1 directory with 8 updates ([#1758](https://github.com/Miragon/bpmn-modeler/issues/1758)) ([c1a1cd3](https://github.com/Miragon/bpmn-modeler/commit/c1a1cd3279cbf9137b337422ed71f05d416c9347))
* **eslint:** fail on an empty arrow function in a port adapter ([#2092](https://github.com/Miragon/bpmn-modeler/issues/2092)) ([265f347](https://github.com/Miragon/bpmn-modeler/commit/265f347268f6a707928505acc6cce154a849213b))
* ignore vitest browser-mode failure artifacts ([#1762](https://github.com/Miragon/bpmn-modeler/issues/1762)) ([1038566](https://github.com/Miragon/bpmn-modeler/commit/1038566eab039a54c1ddabff3c273ee0878f5aa7))
* **main:** release dmn-modeler 0.4.0 ([#1629](https://github.com/Miragon/bpmn-modeler/issues/1629)) ([e719185](https://github.com/Miragon/bpmn-modeler/commit/e71918526b2222ead2d8518d48ed0e459da568cd))
* **main:** release intellij 1.11.0 ([#1632](https://github.com/Miragon/bpmn-modeler/issues/1632)) ([a54491b](https://github.com/Miragon/bpmn-modeler/commit/a54491bcb1574d2b02dd1d76ff2210ac14a172e6))
* **main:** release vscode 1.16.0 ([#1633](https://github.com/Miragon/bpmn-modeler/issues/1633)) ([6e0898a](https://github.com/Miragon/bpmn-modeler/commit/6e0898ab2ae395e588e84b67fa8e30706bbfa53a))
* **modeler-core:** add a report-only Stryker mutation run for domain rules ([#1836](https://github.com/Miragon/bpmn-modeler/issues/1836)) ([606cf25](https://github.com/Miragon/bpmn-modeler/commit/606cf2559cc2588362949e5aef347645882bf503))
* pin document-change, flush-lock and panel-edit invariants ([#1791](https://github.com/Miragon/bpmn-modeler/issues/1791)) ([4523272](https://github.com/Miragon/bpmn-modeler/commit/45232721515ed4850eaf72c7b5431e241c28d90d))
* **properties-panel:** cover the neutral property groups and script buttons ([#1694](https://github.com/Miragon/bpmn-modeler/issues/1694)) ([f5021a2](https://github.com/Miragon/bpmn-modeler/commit/f5021a2c8ea2beb34d20b1383a8b71d9e7eb0d05))
* **properties-panel:** typecheck the workspace in ci ([#1729](https://github.com/Miragon/bpmn-modeler/issues/1729)) ([7cda886](https://github.com/Miragon/bpmn-modeler/commit/7cda886442773b8478f476748a98191ac35abdb8))
* **release:** combine release-please prs into one ([#1680](https://github.com/Miragon/bpmn-modeler/issues/1680)) ([2c813cc](https://github.com/Miragon/bpmn-modeler/commit/2c813ccb7510f965992fa8ef516052149a79e661))
* replace the acceptance gate with collaborator-only pull requests ([#2007](https://github.com/Miragon/bpmn-modeler/issues/2007)) ([6f47518](https://github.com/Miragon/bpmn-modeler/commit/6f47518e8c33d1f60d8981966447c8bd5a080527))
* replace the browser demo with a real VS Code smoke test ([#1718](https://github.com/Miragon/bpmn-modeler/issues/1718)) ([92b2b6e](https://github.com/Miragon/bpmn-modeler/commit/92b2b6e8faa090c31b4b507b9018bb0344460dde))
* **repo-checks:** ban import cycles and unstable workspace dependencies ([#2086](https://github.com/Miragon/bpmn-modeler/issues/2086)) ([d81bb67](https://github.com/Miragon/bpmn-modeler/commit/d81bb677c435aa09f758c2e323c4f69c8149fa3c))
* **shared:** cover the panel resizer, protocol messages, flow order and clipboard ([#1691](https://github.com/Miragon/bpmn-modeler/issues/1691)) ([e9586f3](https://github.com/Miragon/bpmn-modeler/commit/e9586f3274792e01a8d033f5564b20caf0433f90))
* **shared:** lint the shared library source ([#1747](https://github.com/Miragon/bpmn-modeler/issues/1747)) ([f16b03e](https://github.com/Miragon/bpmn-modeler/commit/f16b03e186ddad789a32ea90038753f845b0e57d))
* **vscode-plugin:** move the architecture spec off archunit ([#2084](https://github.com/Miragon/bpmn-modeler/issues/2084)) ([6ba1acd](https://github.com/Miragon/bpmn-modeler/commit/6ba1acd9651bfd5a21efd06d4c7211b7ef6dd20f))
* **vscode-plugin:** report a misplaced port adapter by its path ([#2108](https://github.com/Miragon/bpmn-modeler/issues/2108)) ([137d442](https://github.com/Miragon/bpmn-modeler/commit/137d442ff3e3a689786cf7946d0c89d5cfac243d))

## [1.3.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.2.2...bpmn-modeler-v1.3.0) (2026-10-16)


### 🎉 New Features

* **bpmn-modeler:** replace the mode strip with a compact mode menu ([#1628](https://github.com/Miragon/bpmn-modeler/issues/1628)) ([b0a66ca](https://github.com/Miragon/bpmn-modeler/commit/b0a66cafa3eb077d49c6e54576238c054ed67f6d))
* **bpmn-webview:** search definitions of other models ([#1649](https://github.com/Miragon/bpmn-modeler/issues/1649)) ([1c48e83](https://github.com/Miragon/bpmn-modeler/commit/1c48e833c934a5523e81d01cba882317c3b8f140))


### 🐞 Bug Fixes

* **bpmn-modeler:** bump bpmn-js-bpmnlint to 0.25.0 for diagram-js theme tokens ([#1656](https://github.com/Miragon/bpmn-modeler/issues/1656)) ([f93e3ba](https://github.com/Miragon/bpmn-modeler/commit/f93e3bafe47e80ded0364cb1cf192349cce9cbb8))
* **bpmn-modeler:** bump bpmnlint to 11.15.0 and drop the core rule patch ([#1640](https://github.com/Miragon/bpmn-modeler/issues/1640)) ([680fae4](https://github.com/Miragon/bpmn-modeler/commit/680fae4f9316de550cae34b4cb9b38a065ba5197))
* **bpmn-modeler:** fix quadratic bpmnlint overlap and bpmndi rules ([#1609](https://github.com/Miragon/bpmn-modeler/issues/1609)) ([0966e35](https://github.com/Miragon/bpmn-modeler/commit/0966e35f1abd08589c0e1c9535484ea906efc6dc))
* **bpmn-modeler:** stop duplicating and rebuilding transaction boundaries ([#1620](https://github.com/Miragon/bpmn-modeler/issues/1620)) ([9c9ea61](https://github.com/Miragon/bpmn-modeler/commit/9c9ea61421f7a0013067d33882b1e1ef1b775ce6))
* **bpmn-modeler:** stop redundant lint runs and overlay rebuilds ([#1606](https://github.com/Miragon/bpmn-modeler/issues/1606)) ([a506d75](https://github.com/Miragon/bpmn-modeler/commit/a506d75a3f0405ce339d83fc5fb3fc8ccf7cb719))
* **bpmn-webview:** apply the configured locale before the first import ([#1617](https://github.com/Miragon/bpmn-modeler/issues/1617)) ([63d01ce](https://github.com/Miragon/bpmn-modeler/commit/63d01ce4b3df3f4746d1d44cc44fab914566181e))
* **deps:** dedupe bpmn-js, diagram-js and bpmn-moddle in the lockfile ([#1618](https://github.com/Miragon/bpmn-modeler/issues/1618)) ([d7bc492](https://github.com/Miragon/bpmn-modeler/commit/d7bc492cef4333f543805c79550446287d357c5d))
* **modeler-core:** shorten the host open path and per-edit host work ([#1645](https://github.com/Miragon/bpmn-modeler/issues/1645)) ([575fc55](https://github.com/Miragon/bpmn-modeler/commit/575fc551c337b09b28ad7c80626dec9e54c7479a))
* **standalone:** bump electron to 42.11.8 for security advisories ([#1615](https://github.com/Miragon/bpmn-modeler/issues/1615)) ([84bd712](https://github.com/Miragon/bpmn-modeler/commit/84bd71203b3af66b30c80a95a9f6963a507da401))
* **standalone:** bump electron-builder to 26.17.0 to restore macos signing ([#1623](https://github.com/Miragon/bpmn-modeler/issues/1623)) ([7b65ca5](https://github.com/Miragon/bpmn-modeler/commit/7b65ca55631cf6c89a55b93f1113e48b762b384c))
* **standalone:** restore packaged file search with Theia 1.76 ([#1610](https://github.com/Miragon/bpmn-modeler/issues/1610)) ([6816f03](https://github.com/Miragon/bpmn-modeler/commit/6816f03d7a9339d84d3eeb6382d9f84a475d1545))


### 🔨 Refactoring

* **bpmn-webview:** split the single webview bundle into lazy chunks ([#1638](https://github.com/Miragon/bpmn-modeler/issues/1638)) ([22f9707](https://github.com/Miragon/bpmn-modeler/commit/22f97073ee0b1685a725240e10b6380b7d52bee8))


### 🛠️ Misc

* **bpmn-modeler:** add a large-model generator and perf harness ([#1605](https://github.com/Miragon/bpmn-modeler/issues/1605)) ([75b6616](https://github.com/Miragon/bpmn-modeler/commit/75b66169bc2a87be2a1043e9614309f0637dead9))
* **deps:** bump @miragon/bpmnlint-plugin-rules from 0.10.1 to 0.11.1 in the bpmnlint group ([#1634](https://github.com/Miragon/bpmn-modeler/issues/1634)) ([4a44c3b](https://github.com/Miragon/bpmn-modeler/commit/4a44c3bedfecad682b7822c7d3200fd8049f2ec4))
* **deps:** bump @miragon/bpmnlint-plugin-rules from 0.11.1 to 0.12.0 in the bpmnlint group across 1 directory ([#1653](https://github.com/Miragon/bpmn-modeler/issues/1653)) ([e48efe2](https://github.com/Miragon/bpmn-modeler/commit/e48efe2230fcb4214a7ec84da971bb1fd7b56b9c))
* **deps:** bump the bpmn-io group across 1 directory with 12 updates ([#1644](https://github.com/Miragon/bpmn-modeler/issues/1644)) ([586f66f](https://github.com/Miragon/bpmn-modeler/commit/586f66f3e202646d636fdc480df926bd4552dfe2))
* **deps:** bump the npm-major group across 1 directory with 6 updates ([#1650](https://github.com/Miragon/bpmn-modeler/issues/1650)) ([be237db](https://github.com/Miragon/bpmn-modeler/commit/be237db00ec63fb25c9c717e669e23decead21fc))
* **deps:** bump the npm-minor-patch group across 1 directory with 26 updates ([#1655](https://github.com/Miragon/bpmn-modeler/issues/1655)) ([d0069a9](https://github.com/Miragon/bpmn-modeler/commit/d0069a96f6913cab84abf372f4c03c1bad64e9ba))
* **deps:** unblock dependabot major bumps and fix webview dev preview ([#1631](https://github.com/Miragon/bpmn-modeler/issues/1631)) ([c40e3d7](https://github.com/Miragon/bpmn-modeler/commit/c40e3d7b8848190da2cf207384d4d5d84389bc89))
* **main:** release intellij 1.10.2 ([#1589](https://github.com/Miragon/bpmn-modeler/issues/1589)) ([05ef3b7](https://github.com/Miragon/bpmn-modeler/commit/05ef3b7ce08f2b17f212d0908cf98b63609d7fd4))
* **main:** release vscode 1.14.2 ([#1590](https://github.com/Miragon/bpmn-modeler/issues/1590)) ([a0a3f7d](https://github.com/Miragon/bpmn-modeler/commit/a0a3f7da843396be8c897fa291cedb66b63a6d4f))
* **main:** release vscode 1.15.0 ([#1608](https://github.com/Miragon/bpmn-modeler/issues/1608)) ([8c726cb](https://github.com/Miragon/bpmn-modeler/commit/8c726cbd53f1cefd9e411cd288f4769da05b43a0))

## [1.2.2](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.2.1...bpmn-modeler-v1.2.2) (2026-09-28)


### 🐞 Bug Fixes

* **bpmn-modeler:** hide lint toolbar during token simulation ([#1601](https://github.com/Miragon/bpmn-modeler/issues/1601)) ([c6bc75f](https://github.com/Miragon/bpmn-modeler/commit/c6bc75f58b34ef2d9f494329f3cec8a3c17bf099))
* **bpmn-modeler:** keep lint issue list above neighbouring icons ([#1602](https://github.com/Miragon/bpmn-modeler/issues/1602)) ([c269238](https://github.com/Miragon/bpmn-modeler/commit/c26923860d8b7c379ddb86b6366038250b9c9859))


### 🛠️ Misc

* **main:** release dmn-modeler 0.3.1 ([#1573](https://github.com/Miragon/bpmn-modeler/issues/1573)) ([2b8f54a](https://github.com/Miragon/bpmn-modeler/commit/2b8f54a9175ca9e1fd92b474f8ae434e413f11b8))
* **main:** release intellij 1.10.1 ([#1581](https://github.com/Miragon/bpmn-modeler/issues/1581)) ([09d46b3](https://github.com/Miragon/bpmn-modeler/commit/09d46b3ce4a98386c69cd72e331fa5e0088e857d))
* **main:** release vscode 1.14.1 ([#1574](https://github.com/Miragon/bpmn-modeler/issues/1574)) ([436ab2a](https://github.com/Miragon/bpmn-modeler/commit/436ab2abd63c9be55b6fcafb7b91327830307704))

## [1.2.1](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.2.0...bpmn-modeler-v1.2.1) (2026-09-23)


### 🐞 Bug Fixes

* **dark-mode:** change color in property panel ([#1584](https://github.com/Miragon/bpmn-modeler/issues/1584)) ([d9bda28](https://github.com/Miragon/bpmn-modeler/commit/d9bda28190e5f09adc4eb8da8f5ebdc97866a7de))
* support git in linux standalone app ([#1576](https://github.com/Miragon/bpmn-modeler/issues/1576)) ([679668f](https://github.com/Miragon/bpmn-modeler/commit/679668fd3f681a4d7fd593cd05fa6d032f885d51))


### 🛠️ Misc

* **deps:** bump the npm-minor-patch group across 1 directory with 26 updates ([#1566](https://github.com/Miragon/bpmn-modeler/issues/1566)) ([1c798c6](https://github.com/Miragon/bpmn-modeler/commit/1c798c6cfc9e98a19d489d1aa65aa930453d5109))
* **deps:** bump the npm-minor-patch group across 1 directory with 9 updates ([#1579](https://github.com/Miragon/bpmn-modeler/issues/1579)) ([bff9451](https://github.com/Miragon/bpmn-modeler/commit/bff945149e4b616a270d0f9685e0d34b1f1f4d78))
* **main:** release dmn-modeler 0.3.0 ([#1540](https://github.com/Miragon/bpmn-modeler/issues/1540)) ([f315e1e](https://github.com/Miragon/bpmn-modeler/commit/f315e1e2f6248536e16e05a2f8cee0e2f135ea26))
* **main:** release intellij 1.10.0 ([#1548](https://github.com/Miragon/bpmn-modeler/issues/1548)) ([14f407f](https://github.com/Miragon/bpmn-modeler/commit/14f407fa3e3c40a0c5fb97e94e28cd13e6d6af26))
* **main:** release vscode 1.14.0 ([#1550](https://github.com/Miragon/bpmn-modeler/issues/1550)) ([688f8a9](https://github.com/Miragon/bpmn-modeler/commit/688f8a9d9eab0cdc742619c6791818201cb2db00))

## [1.2.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.1.0...bpmn-modeler-v1.2.0) (2026-09-21)


### 🎉 New Features

* **bpmn-modeler:** fit a sub-process to the viewport on first drilldown ([#1425](https://github.com/Miragon/bpmn-modeler/issues/1425)) ([72efe5b](https://github.com/Miragon/bpmn-modeler/commit/72efe5bda519b6c1c849efb35734f8e7d1532fa7))
* **deployment:** add named deployment targets and endpoint overrides ([#1552](https://github.com/Miragon/bpmn-modeler/issues/1552)) ([77f36e5](https://github.com/Miragon/bpmn-modeler/commit/77f36e5ebfcb7c9e73f9341ff9fce50cc51eee2b))
* **dmn-modeler:** support empty (null) inputs in the dmn simulation ([#1568](https://github.com/Miragon/bpmn-modeler/issues/1568)) ([#1569](https://github.com/Miragon/bpmn-modeler/issues/1569)) ([11528f7](https://github.com/Miragon/bpmn-modeler/commit/11528f75e1ef9380481306a564b9c8963152bf55))


### 🐞 Bug Fixes

* **bpmn-modeler:** translate append menu and element template chooser ([#1547](https://github.com/Miragon/bpmn-modeler/issues/1547)) ([63b0493](https://github.com/Miragon/bpmn-modeler/commit/63b0493e5c998c51af124465472ee0004b63127f))
* **editor:** bump bpmnlint to 11.14.0 with bundled superfluous-label ([#1564](https://github.com/Miragon/bpmn-modeler/issues/1564)) ([e121ad1](https://github.com/Miragon/bpmn-modeler/commit/e121ad1805be8c84852e2c9f401334b2ca9c6d21))


### 📔 Documentation

* **adr:** consolidate decisions into living topic records ([#1554](https://github.com/Miragon/bpmn-modeler/issues/1554)) ([583663d](https://github.com/Miragon/bpmn-modeler/commit/583663da6052b10c6bba16b297829d697ea18123))


### 🛠️ Misc

* add acceptance-gate triage and AI-contribution governance ([#1551](https://github.com/Miragon/bpmn-modeler/issues/1551)) ([a2094d4](https://github.com/Miragon/bpmn-modeler/commit/a2094d406f640ad1ff4c7a47a9c1d8bf5de18224))
* **bpmn-modeler:** close the release-gate blind spots ([#1549](https://github.com/Miragon/bpmn-modeler/issues/1549)) ([90a07d5](https://github.com/Miragon/bpmn-modeler/commit/90a07d598f7fabeb04dcb1ca3fde8774dbfb9c68))
* **bpmn-modeler:** consolidate duplicated template metadata types ([#1546](https://github.com/Miragon/bpmn-modeler/issues/1546)) ([945a9c2](https://github.com/Miragon/bpmn-modeler/commit/945a9c2f2ee6c1d47c0767aa63c5b41dd5afe981))
* **deps:** bump knip and lint-staged ([#1557](https://github.com/Miragon/bpmn-modeler/issues/1557)) ([ed40592](https://github.com/Miragon/bpmn-modeler/commit/ed4059274a1d248b99fed93f92de02d22072cf0f))
* **deps:** bump properties-panel, vite and archunit ([#1560](https://github.com/Miragon/bpmn-modeler/issues/1560)) ([e43a387](https://github.com/Miragon/bpmn-modeler/commit/e43a387ed71c18fa34821ae68bfb76725a9066d5))
* **deps:** bump the npm-major group across 1 directory with 5 updates ([#1527](https://github.com/Miragon/bpmn-modeler/issues/1527)) ([165049f](https://github.com/Miragon/bpmn-modeler/commit/165049f757243bad1e4e98fab16f90132c798048))
* **main:** release intellij 1.9.0 ([#1538](https://github.com/Miragon/bpmn-modeler/issues/1538)) ([08ea2c3](https://github.com/Miragon/bpmn-modeler/commit/08ea2c32ac05fdaeaab251229e56c5c0b2ae586b))
* **main:** release vscode 1.13.0 ([#1539](https://github.com/Miragon/bpmn-modeler/issues/1539)) ([b7283e9](https://github.com/Miragon/bpmn-modeler/commit/b7283e9631e3c57b9d64ab0d080589e4d4902701))

## [1.1.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v1.0.0...bpmn-modeler-v1.1.0) (2026-09-14)


### 🎉 New Features

* **bpmn-modeler:** stamp execution platform on engine-bound newDiagram ([#1536](https://github.com/Miragon/bpmn-modeler/issues/1536)) ([e742f59](https://github.com/Miragon/bpmn-modeler/commit/e742f59ba5135625cd5576857d77e37a2f313255))


### 🐞 Bug Fixes

* **bpmn-modeler:** keep panel-host flex layout under the diagram shell ([#1541](https://github.com/Miragon/bpmn-modeler/issues/1541)) ([69391c5](https://github.com/Miragon/bpmn-modeler/commit/69391c55d59753abe33560f51279f825a9482538))


### 🔨 Refactoring

* **bpmn-modeler:** isolate private upstream access behind typed adapters ([#1537](https://github.com/Miragon/bpmn-modeler/issues/1537)) ([60c58a8](https://github.com/Miragon/bpmn-modeler/commit/60c58a862728187d3ba7908eca82dcd486c20921))
* **bpmn-modeler:** share lifecycle primitives across surfaces ([#1535](https://github.com/Miragon/bpmn-modeler/issues/1535)) ([bba5706](https://github.com/Miragon/bpmn-modeler/commit/bba57064d09c0096882c53108181538947f92fa8))


### 🛠️ Misc

* **main:** release intellij 1.8.0 ([#1368](https://github.com/Miragon/bpmn-modeler/issues/1368)) ([b46c535](https://github.com/Miragon/bpmn-modeler/commit/b46c535ad8ec8c7a602bfc437889f9ea2f55265d))
* **main:** release vscode 1.12.0 ([#1448](https://github.com/Miragon/bpmn-modeler/issues/1448)) ([c917f93](https://github.com/Miragon/bpmn-modeler/commit/c917f934085f59eb51a2f9813942f6fa65205905))

## [1.0.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v0.2.0...bpmn-modeler-v1.0.0) (2026-09-13)


### ⚠ BREAKING CHANGES

* **bpmn-modeler:** make the lint stack injectable via /lint subpath ([#1430](https://github.com/Miragon/bpmn-modeler/issues/1430))

### 🎉 New Features

* **bpmn-modeler:** add capabilities.modelNavigation on /design ([#1457](https://github.com/Miragon/bpmn-modeler/issues/1457)) ([ca82ae1](https://github.com/Miragon/bpmn-modeler/commit/ca82ae17682b4cf68678ff49f6fdef70b7bf460a))
* **bpmn-modeler:** add capabilities.modelNavigation on /viewer ([#1458](https://github.com/Miragon/bpmn-modeler/issues/1458)) ([fe59e3c](https://github.com/Miragon/bpmn-modeler/commit/fe59e3cdc8762265b7fac5bd12a02ff124b4e28f))
* **bpmn-modeler:** add engine-neutral createDesigner() on /design subpath ([#1437](https://github.com/Miragon/bpmn-modeler/issues/1437)) ([7a43774](https://github.com/Miragon/bpmn-modeler/commit/7a437747b29dadd600312d1bb8c48ca88af6b9fc))
* **bpmn-modeler:** add engine-neutral properties-panel lib with mode filter ([#1451](https://github.com/Miragon/bpmn-modeler/issues/1451)) ([860badb](https://github.com/Miragon/bpmn-modeler/commit/860badbc85d9b8e772fc42c8f893f3dc2c25022b))
* **bpmn-modeler:** add opt-in readonly properties panel on /viewer ([#1455](https://github.com/Miragon/bpmn-modeler/issues/1455)) ([fc045c0](https://github.com/Miragon/bpmn-modeler/commit/fc045c0d77ccdaba14ce68817bf81caf14e2c202))
* **bpmn-modeler:** add public view-state capture/restore on all handles ([#1450](https://github.com/Miragon/bpmn-modeler/issues/1450)) ([fb1f042](https://github.com/Miragon/bpmn-modeler/commit/fb1f04272018bd08451d71c6f7f1aea63d14b4e7))
* **bpmn-modeler:** add readonly createViewer() on /viewer subpath ([#1433](https://github.com/Miragon/bpmn-modeler/issues/1433)) ([03d6c6b](https://github.com/Miragon/bpmn-modeler/commit/03d6c6bc4add529c52f256cce9729523116d22ac))
* **bpmn-modeler:** add runtime design/implement mode on createModeler ([#1452](https://github.com/Miragon/bpmn-modeler/issues/1452)) ([786a045](https://github.com/Miragon/bpmn-modeler/commit/786a04582ee359b559aab90f70b26e99fb621496))
* **bpmn-modeler:** add view/design/implement session on /mode subpath ([#1469](https://github.com/Miragon/bpmn-modeler/issues/1469)) ([ddc666f](https://github.com/Miragon/bpmn-modeler/commit/ddc666f2be8cc63cf0757dbdb56814a97d80585c))
* **bpmn-modeler:** allow passing custom moddleExtensions to createModeler ([#1412](https://github.com/Miragon/bpmn-modeler/issues/1412)) ([22ecded](https://github.com/Miragon/bpmn-modeler/commit/22ecded679bbf32827614db14e64f68ecd0661a9))
* **bpmn-modeler:** export detectEngine(xml) engine-detection helper ([#1415](https://github.com/Miragon/bpmn-modeler/issues/1415)) ([d794d70](https://github.com/Miragon/bpmn-modeler/commit/d794d7064cf9adb79709a2804599e043993aad39))
* **bpmn-modeler:** freeze a typed contract for the core bpmn-js services ([#1410](https://github.com/Miragon/bpmn-modeler/issues/1410)) ([38208a3](https://github.com/Miragon/bpmn-modeler/commit/38208a30808e5a73d152ad7aff9e062fb89283d6))
* **bpmn-modeler:** make the lint stack injectable via /lint subpath ([#1430](https://github.com/Miragon/bpmn-modeler/issues/1430)) ([5536855](https://github.com/Miragon/bpmn-modeler/commit/5536855cfef04842ddcbd58d23da8717c10508cc))
* **bpmn-modeler:** mode-invariant minimap, token simulation and focus reticle ([#1471](https://github.com/Miragon/bpmn-modeler/issues/1471)) ([6b20f9a](https://github.com/Miragon/bpmn-modeler/commit/6b20f9a84e352a9bf718102e80003ca748c93d23))
* **bpmn-modeler:** opt-in linting on /design and per-mode lint configs ([#1472](https://github.com/Miragon/bpmn-modeler/issues/1472)) ([5141b8a](https://github.com/Miragon/bpmn-modeler/commit/5141b8aec8d6e4674e0d76df5f25ca4ec1935ae3))
* **bpmn-modeler:** theme per instance via data-bpmn-theme attribute ([#1429](https://github.com/Miragon/bpmn-modeler/issues/1429)) ([35011ef](https://github.com/Miragon/bpmn-modeler/commit/35011ef81df19b5cdef29eef2835f6acbe1086ea))
* **bpmn-webview:** add view/design/implement mode switch to the hosts ([#1468](https://github.com/Miragon/bpmn-modeler/issues/1468)) ([46a0d58](https://github.com/Miragon/bpmn-modeler/commit/46a0d58a7ade3a77da273b7a8356bd2f39a867ec))
* **demo-webapp:** add canvas-side mode strip for view/design/implement ([#1459](https://github.com/Miragon/bpmn-modeler/issues/1459)) ([a3e5c27](https://github.com/Miragon/bpmn-modeler/commit/a3e5c27a80c4f2dbab52e0bbc588dba5f2c5751f))
* **demo-webapp:** consume @miragon/dmn-modeler on the dmn page ([#1483](https://github.com/Miragon/bpmn-modeler/issues/1483)) ([b4c06a3](https://github.com/Miragon/bpmn-modeler/commit/b4c06a3428f887f36cfddf2b32642b07b484115e))
* **dmn-modeler:** container-scoped theming via data-dmn-theme ([#1475](https://github.com/Miragon/bpmn-modeler/issues/1475)) ([e2eb4b8](https://github.com/Miragon/bpmn-modeler/commit/e2eb4b89287ad4ef91c4918a0221f471f5c6d721))
* **dmn-modeler:** translate the dmn-js ui ([#1480](https://github.com/Miragon/bpmn-modeler/issues/1480)) ([4cf70dd](https://github.com/Miragon/bpmn-modeler/commit/4cf70ddd12974083c377c92b0f0bc44c33708adf))
* **dmn-webview:** extract the host-free dmn modeler into @miragon/dmn-modeler ([#1474](https://github.com/Miragon/bpmn-modeler/issues/1474)) ([383a949](https://github.com/Miragon/bpmn-modeler/commit/383a94943dd10a8e77fd5bf6d754112bbc0d0007))
* form-io editor ([#1363](https://github.com/Miragon/bpmn-modeler/issues/1363)) ([9c079e0](https://github.com/Miragon/bpmn-modeler/commit/9c079e0d980aa94b93d907083db5d92a06c3f822))
* format diagram ([#1482](https://github.com/Miragon/bpmn-modeler/issues/1482)) ([e724883](https://github.com/Miragon/bpmn-modeler/commit/e724883f10d2758fdf7f74415bcbdec7fa59c335))
* **properties-panel:** vendor upstream element-type header icons ([#1512](https://github.com/Miragon/bpmn-modeler/issues/1512)) ([9e33736](https://github.com/Miragon/bpmn-modeler/commit/9e33736fa9601290f7ac1a45f06c8b5101a28880))


### 🐞 Bug Fixes

* **append-menu:** honor the bpmn type chosen for a multi-type template ([#1517](https://github.com/Miragon/bpmn-modeler/issues/1517)) ([9e63dff](https://github.com/Miragon/bpmn-modeler/commit/9e63dff85c678d8fe1e14d28d754340165befcaa))
* **append-menu:** restore flat menu entries under camunda-bpmn-js 5.33 ([#1428](https://github.com/Miragon/bpmn-modeler/issues/1428)) ([d512d6c](https://github.com/Miragon/bpmn-modeler/commit/d512d6cec9d0c043ad35f5d24c46e2501621ee9b))
* **bpmn-modeler:** destroy partially initialised surfaces when a factory fails ([#1522](https://github.com/Miragon/bpmn-modeler/issues/1522)) ([9ac9031](https://github.com/Miragon/bpmn-modeler/commit/9ac90313fcafe2c1ca8657bc4ad4d258d8c6a40a))
* **bpmn-modeler:** keep restored viewport and clear empty selection ([#1518](https://github.com/Miragon/bpmn-modeler/issues/1518)) ([fa5298c](https://github.com/Miragon/bpmn-modeler/commit/fa5298c1ce1d4c45e42ca63d8ff465694b37b09d))
* **bpmn-modeler:** make mode-session recreate transaction-safe ([#1515](https://github.com/Miragon/bpmn-modeler/issues/1515)) ([7c4a85d](https://github.com/Miragon/bpmn-modeler/commit/7c4a85d4815d2d198e934a620f10bf427b7bbe89))
* **bpmn-modeler:** make text clipboard polyfill per-instance and disposable ([#1513](https://github.com/Miragon/bpmn-modeler/issues/1513)) ([88d0a93](https://github.com/Miragon/bpmn-modeler/commit/88d0a93412020220a966ab50ebd29398b00015a8))
* **bpmn-modeler:** open subprocess diagrams during diff navigation ([#1532](https://github.com/Miragon/bpmn-modeler/issues/1532)) ([1cf38a0](https://github.com/Miragon/bpmn-modeler/commit/1cf38a015238dad7095b9615874be4546bc10f5c))
* **bpmn-modeler:** report failing debounced saves once via onError ([#1497](https://github.com/Miragon/bpmn-modeler/issues/1497)) ([#1528](https://github.com/Miragon/bpmn-modeler/issues/1528)) ([3b665ba](https://github.com/Miragon/bpmn-modeler/commit/3b665ba8b4f94653e11ab08487c36eb817775cc8))
* **bpmn-modeler:** reset host lint config on payload-free handback ([#1526](https://github.com/Miragon/bpmn-modeler/issues/1526)) ([36dae2f](https://github.com/Miragon/bpmn-modeler/commit/36dae2fb659afbc792717828459d9235bfe98d18))
* **bpmn-modeler:** start backward diff navigation at the last change ([#1525](https://github.com/Miragon/bpmn-modeler/issues/1525)) ([87de742](https://github.com/Miragon/bpmn-modeler/commit/87de742f945003fe6d001a9b5072476d6e792be8))
* **bpmn-modeler:** stop debounced callbacks firing after destroy ([#1523](https://github.com/Miragon/bpmn-modeler/issues/1523)) ([9414cc9](https://github.com/Miragon/bpmn-modeler/commit/9414cc993092492560798ec99c13bed9d19cbad5))
* **bpmn-modeler:** support packed packages in nested installs ([#1508](https://github.com/Miragon/bpmn-modeler/issues/1508)) ([bbefb36](https://github.com/Miragon/bpmn-modeler/commit/bbefb36fd3ffe01fd9cc5bd6e0b736120a86eb88))
* **diff:** detect execution property changes across engines ([#1510](https://github.com/Miragon/bpmn-modeler/issues/1510)) ([23bf6d9](https://github.com/Miragon/bpmn-modeler/commit/23bf6d92a7a580bee3e4d2ef357d9c48851c64f1))
* **modeler-types:** detect engine from the definitions root attributes ([#1524](https://github.com/Miragon/bpmn-modeler/issues/1524)) ([f67a332](https://github.com/Miragon/bpmn-modeler/commit/f67a332ea0b9d3396c397071c1ee83f5008005da))
* **properties-panel:** reconcile selection made before panel subscribes ([#1521](https://github.com/Miragon/bpmn-modeler/issues/1521)) ([2c623eb](https://github.com/Miragon/bpmn-modeler/commit/2c623ebc1e81cde838da340823c6c64e031a8645))


### 🔨 Refactoring

* **bpmn-modeler:** move diff rendering primitives to /viewer subpath ([#1449](https://github.com/Miragon/bpmn-modeler/issues/1449)) ([0220101](https://github.com/Miragon/bpmn-modeler/commit/0220101c6f0605797e8cffe5a857f0dd668a1d29))
* **bpmn-modeler:** trim redundant internal comments ([#1509](https://github.com/Miragon/bpmn-modeler/issues/1509)) ([5bd506b](https://github.com/Miragon/bpmn-modeler/commit/5bd506b0c0af4af135c483d18341f879f7cab8ab))
* **dmn-webview:** replace singleton with per-instance facade ([#1473](https://github.com/Miragon/bpmn-modeler/issues/1473)) ([f4ce218](https://github.com/Miragon/bpmn-modeler/commit/f4ce21857fe6498260f8cad0ac1758d7fe7e86a6))
* **dmn-webview:** rewire as a thin host adapter over @miragon/dmn-modeler ([#1476](https://github.com/Miragon/bpmn-modeler/issues/1476)) ([447236f](https://github.com/Miragon/bpmn-modeler/commit/447236f9efe4af3f7eaa2e824e4a6c6f354ceacc))
* **shared:** move webview panel chrome from modeler-types to shared ([#1454](https://github.com/Miragon/bpmn-modeler/issues/1454)) ([2093954](https://github.com/Miragon/bpmn-modeler/commit/2093954111bb2ebd02d05c36996d74a0b4e30fd4))


### 📔 Documentation

* update print statement from 'Hello' to 'Goodbye' ([d37f7e2](https://github.com/Miragon/bpmn-modeler/commit/d37f7e213f3380c486a08f1a61f10085da51b84d))


### 🛠️ Misc

* **agents:** share Claude and Codex setup and refresh guides ([#1507](https://github.com/Miragon/bpmn-modeler/issues/1507)) ([05c00ef](https://github.com/Miragon/bpmn-modeler/commit/05c00efdc014e311c52ce1837e1ec7835ff942be))
* **deps:** align internal lib peer ranges and constrain peers ([#1530](https://github.com/Miragon/bpmn-modeler/issues/1530)) ([bdf265e](https://github.com/Miragon/bpmn-modeler/commit/bdf265ea927c3671f9a2735a7e757f25f95ebb1b))
* **deps:** bump the npm-minor-patch group across 1 directory with 29 updates ([#1414](https://github.com/Miragon/bpmn-modeler/issues/1414)) ([2dd39d3](https://github.com/Miragon/bpmn-modeler/commit/2dd39d3e9d590a51a4ce1572d22523f82548cf0d))
* **deps:** update dependencies and resolve critical vulnerabilities ([#1531](https://github.com/Miragon/bpmn-modeler/issues/1531)) ([6f4ac58](https://github.com/Miragon/bpmn-modeler/commit/6f4ac58b6d2f5b04fe520e169d8763971fa30967))
* **dmn-modeler:** add the npm publishing pipeline and release line ([#1484](https://github.com/Miragon/bpmn-modeler/issues/1484)) ([bc2658c](https://github.com/Miragon/bpmn-modeler/commit/bc2658c03f6ef1af18f812fb6550edce62924e42))
* **main:** release vscode 1.11.0 ([#1369](https://github.com/Miragon/bpmn-modeler/issues/1369)) ([bff0d93](https://github.com/Miragon/bpmn-modeler/commit/bff0d93a8534baf70bd04c9ffc368697bfcd5fc9))
* **release:** make bpmn-modeler the root release component ([#1431](https://github.com/Miragon/bpmn-modeler/issues/1431)) ([719127d](https://github.com/Miragon/bpmn-modeler/commit/719127d2798e993b90e490b8f03bafea18968678))

## [0.2.0](https://github.com/Miragon/bpmn-modeler/compare/bpmn-modeler-v0.1.0...bpmn-modeler-v0.2.0) (2026-08-31)


### 🎉 New Features

* **bpmn-webview:** add a public diff api to @miragon/bpmn-modeler ([#1396](https://github.com/Miragon/bpmn-modeler/issues/1396)) ([473f813](https://github.com/Miragon/bpmn-modeler/commit/473f8137418b9d608c1a099334280fc6051356de))
* **bpmn-webview:** extract the host-free modeler into @miragon/bpmn-modeler ([#1393](https://github.com/Miragon/bpmn-modeler/issues/1393)) ([e8f9c0e](https://github.com/Miragon/bpmn-modeler/commit/e8f9c0e1caeeffbacd833ed94cf68d91c2b9f185))


### 🔨 Refactoring

* **bpmn-webview:** rewire as a thin host adapter over @miragon/bpmn-modeler ([#1395](https://github.com/Miragon/bpmn-modeler/issues/1395)) ([04be5a5](https://github.com/Miragon/bpmn-modeler/commit/04be5a5af47d7ea8e2c5283d47d3e53cc0406abb))


### 📔 Documentation

* **bpmn-modeler:** clean up extraction-era comments ([#1400](https://github.com/Miragon/bpmn-modeler/issues/1400)) ([a8db080](https://github.com/Miragon/bpmn-modeler/commit/a8db0805c8744f522de9e9bb020dec0f6a39a5fb))
* change description of BPMN modeler to opinionated ([528c28f](https://github.com/Miragon/bpmn-modeler/commit/528c28f07dc8b1145cda06e57ba83b462ddd5f87))


### 🛠️ Misc

* **bpmn-modeler:** add the npm publishing pipeline ([#1397](https://github.com/Miragon/bpmn-modeler/issues/1397)) ([e56dc7e](https://github.com/Miragon/bpmn-modeler/commit/e56dc7e1daa8ab64233b75af7d2c41b94f63668c))
