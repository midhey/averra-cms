# Changelog

## [0.22.0](https://github.com/midhey/averra-cms/compare/v0.21.0...v0.22.0) (2027-01-02)


### Features

* **admin:** add the site search switch to the header screen ([a53fc09](https://github.com/midhey/averra-cms/commit/a53fc0989d1d37a2fb39d2a08f06afda68447713))
* **admin:** edit record page templates and record blocks in the page editor ([bc7beb2](https://github.com/midhey/averra-cms/commit/bc7beb2ea509ae895cc36edab8c020c595b45dd8))
* **admin:** manage services, portfolio and custom records ([fdc5c04](https://github.com/midhey/averra-cms/commit/fdc5c0412ce0acde8de3578e3c0be6c6ae1c6956))
* **admin:** offer records as menu targets, grouped by type ([24b662a](https://github.com/midhey/averra-cms/commit/24b662a4b970aa27c0fbd3c1288a465f80f2ee54))
* **admin:** page sections, moving pages and safe section removal ([d14fd31](https://github.com/midhey/averra-cms/commit/d14fd31b6e722ac61c98f470c53c9aea875325c3))
* **admin:** show records in the theme, header and site script previews ([10283fb](https://github.com/midhey/averra-cms/commit/10283fbf505c1e7ad5ffba91d882d1d1ea80d0c5))
* **api:** add record types and records with their own pages ([1e36941](https://github.com/midhey/averra-cms/commit/1e369419d0bf6593fdc4bb6c87f1659eef845ba3))
* **api:** add tables for record types, records and their former addresses ([665f4a2](https://github.com/midhey/averra-cms/commit/665f4a232c61d54d7061893b3556c3f3edb689c0))
* **api:** carry record types and records through site exports and templates ([0c603c0](https://github.com/midhey/averra-cms/commit/0c603c0fac1f8d266af6a68c3a803675e07b9740))
* **api:** match word forms with fleeting vowels in site search ([8c4fa4e](https://github.com/midhey/averra-cms/commit/8c4fa4e7971012b4cc5be76f8f79fbcc8f275a44))
* **api:** refuse to enable search while a page holds /search ([466d4d0](https://github.com/midhey/averra-cms/commit/466d4d0044dd552b5826b9c8ed89925e9aa08c98))
* **api:** serve the site search page ([5a8abd5](https://github.com/midhey/averra-cms/commit/5a8abd5511c640247e7869c450b9b89fa3a25e4e))
* **api:** site sections, moving pages and redirects from old addresses ([7a9ab43](https://github.com/midhey/averra-cms/commit/7a9ab436683afcb5096d67a5d09f41b20ba49200))
* **blocks:** add the search link to the site header ([bbaff96](https://github.com/midhey/averra-cms/commit/bbaff960545a0a3bdb740734c4c72993c97468ab))
* **blocks:** render record lists, record page header and record fields ([52f8412](https://github.com/midhey/averra-cms/commit/52f8412db6ac9c1f8099bbf8575ce3391cb8cc4f))
* **blocks:** show breadcrumbs on pages inside sections ([9a232c7](https://github.com/midhey/averra-cms/commit/9a232c7beee05b729fd879731aced841e2117c91))
* **deploy:** route /search on the site domain to the API ([067b796](https://github.com/midhey/averra-cms/commit/067b796c9f5716b20418a7079c8ca09dce3a8cbf))
* **learn:** record lesson audio on the server and redesign the voice screen ([9397bce](https://github.com/midhey/averra-cms/commit/9397bce0f2d40c5eda56c45ae5f8077dd1dd2394))
* **mcp:** describe the header search field ([e68c7da](https://github.com/midhey/averra-cms/commit/e68c7da2ff4b01c94ff6bd9a329d8949862aa65a))
* **mcp:** read record types and records and save record drafts ([4248ef0](https://github.com/midhey/averra-cms/commit/4248ef0595f15ffc638cbdb2730ca6cd230eccc0))
* **mcp:** work with pages inside sections ([b435b1d](https://github.com/midhey/averra-cms/commit/b435b1db370840ec3a42fbb0d82f08d0d70ff547))
* **renderer:** build pages inside sections and follow moved pages in dev ([fdb49a3](https://github.com/midhey/averra-cms/commit/fdb49a3777616579d462365e6b4c380626463a14))
* **renderer:** build record pages from the type template ([a3c3736](https://github.com/midhey/averra-cms/commit/a3c3736aa5b8d8eb27ff8a30f0030d9e28f1510b))
* **renderer:** build search frame and index when search is on ([7d95b2d](https://github.com/midhey/averra-cms/commit/7d95b2dcf6f5478242633bc3fa12a73abce3f741))
* **schema:** add record types, relation fields and record blocks ([54ca1c3](https://github.com/midhey/averra-cms/commit/54ca1c3236e268d78d21e8b9982a5ede52991049))
* **schema:** add site search index contract and header switch ([3755e3a](https://github.com/midhey/averra-cms/commit/3755e3a3f1e6683e96055d10d447fda7ac6a6a0c))
* **schema:** let a titled record list be the main heading of a section page ([c2ecb7c](https://github.com/midhey/averra-cms/commit/c2ecb7ccfc412fadce231e7a3bc7604ed5d5e47d))
* **schema:** name records in the admin with the preset's own words ([219ff71](https://github.com/midhey/averra-cms/commit/219ff71d68c0e6f7f31882afdc09ec368c0bde96))
* **schema:** name the empty and unknown fields of a record, keep the template out of search ([1ad5564](https://github.com/midhey/averra-cms/commit/1ad5564a65043bbe5ede17b09e9a462fa86e9d2e))
* **schema:** nested page addresses and links that follow a moved page ([16a2d21](https://github.com/midhey/averra-cms/commit/16a2d216b62c4e6133b256639fe7abd12c5f5e5b))
* **schema:** reserve the /search address for site search ([6117258](https://github.com/midhey/averra-cms/commit/6117258da5e60c5821c364cc2bf5bca37fb4011d))


### Bug Fixes

* **accounts:** share sign-in code limits between the site cabinet and Learn ([1c0d495](https://github.com/midhey/averra-cms/commit/1c0d49528e3c39167e1f5cb3fb3e012803ca11a4))
* **admin:** ask about unsaved edits before signing out and keep them in mail settings ([534f977](https://github.com/midhey/averra-cms/commit/534f9778550d2f438b22c155f1b250042eae8804))
* **admin:** edit lists on Safari 15 and stop the build when newer array methods appear ([345b5af](https://github.com/midhey/averra-cms/commit/345b5afa77c5e14fb885f7a31003c75317a9e381))
* **admin:** expire SMTP checks when saved settings change ([60fcfb9](https://github.com/midhey/averra-cms/commit/60fcfb90175aef8b61bb3ddaf6cb9aeb1d1653cb))
* **admin:** give old iPhones the phone layout that screens pick through matchMedia ([da4f5e3](https://github.com/midhey/averra-cms/commit/da4f5e37af3f08ed8fd12dee895140de8dd953c0))
* **admin:** hold a draft action until it is finished and protect edits around address changes ([9ff9dd8](https://github.com/midhey/averra-cms/commit/9ff9dd8b94cf16687303f0b6e67250fd51b57c86))
* **admin:** keep a value being typed in the record form and warn about removed nested fields ([e8274c2](https://github.com/midhey/averra-cms/commit/e8274c26de6457aaf536d7fbd024bdafe44235a3))
* **admin:** keep other field errors while editing a record and recover from a failed relation list ([962a138](https://github.com/midhey/averra-cms/commit/962a138ea8fa759ba58c6e512d246de84eaa4565))
* **admin:** keep the current screen after a delayed page copy or move ([2f6bf07](https://github.com/midhey/averra-cms/commit/2f6bf07e350046bf25bae0464f035dffdd51a7e7))
* **admin:** keep the other person's header and footer texts on a look change ([6d985cb](https://github.com/midhey/averra-cms/commit/6d985cba34e31f1a9b5b1841717bdb90e2653134))
* **admin:** keep the screen and field focus after a wrong password ([537be1f](https://github.com/midhey/averra-cms/commit/537be1f90a57b980f7706aa6b265937cdd11c0cd))
* **admin:** keep the screen and field focus after a wrong password ([7be8282](https://github.com/midhey/averra-cms/commit/7be8282bb6f952864f2336254c87013836e2173d))
* **admin:** lock the form while its content is about to be replaced ([13af567](https://github.com/midhey/averra-cms/commit/13af567611952e4532595fced917931846585b33))
* **admin:** mention pnpm dev on connection loss only in development ([3a95aef](https://github.com/midhey/averra-cms/commit/3a95aef1b6d6a96262fda64252527eca9240eb05))
* **admin:** name the record a lead came from and update e2e for the new block ([10d08df](https://github.com/midhey/averra-cms/commit/10d08df68c9c749f4c7ca5b73c957becc860cdec))
* **admin:** never save over another page that took the address ([f3f81bd](https://github.com/midhey/averra-cms/commit/f3f81bdd60a8edf1f54dd868da585b6a51bf4a08))
* **admin:** open code editors on Safari 15 and check the whole build for what it lacks ([5ba26db](https://github.com/midhey/averra-cms/commit/5ba26db2114a521769ff665a0031b59e3f7f95c5))
* **admin:** polish the page tree, the address button and the theme preview ([1b5f1aa](https://github.com/midhey/averra-cms/commit/1b5f1aa7a2efbe40393ea38fa9d3d2ee7836e6f5))
* **admin:** preserve edits reverted during header and footer saves ([4b2891b](https://github.com/midhey/averra-cms/commit/4b2891b8b8f0b12708b4a989ba240c04f9146dd8))
* **admin:** prevent edits while signing out ([1e27f86](https://github.com/midhey/averra-cms/commit/1e27f8601d233c0a897622fdee7f4de00ab4ccc0))
* **admin:** publish the header and footer exactly as shown after restoring a version ([8b0f2a4](https://github.com/midhey/averra-cms/commit/8b0f2a4d21e3b040a9cd28325590f26d0186bcc4))
* **admin:** reread the record type after a rejected save ([7d1c963](https://github.com/midhey/averra-cms/commit/7d1c963e67b28d0f869e448cdb2b521f185e4ba1))
* **admin:** serialize record changes while moving an address ([1c47af2](https://github.com/midhey/averra-cms/commit/1c47af202e20292caa2a8845202094b8fd628940))
* **admin:** show record hints for fields nested in a record group ([f7b05fc](https://github.com/midhey/averra-cms/commit/f7b05fca7c61f292a5219930df2002210248119e))
* **admin:** show removed options and required choices in the record form ([7dfaa55](https://github.com/midhey/averra-cms/commit/7dfaa55995ae7c9bc4ce8b5564c1c798f301702f))
* **admin:** show the current mail text and drop outdated lists as soon as they change ([aa46ac4](https://github.com/midhey/averra-cms/commit/aa46ac43a21e5b7369eaaee825935210ab406033))
* **admin:** show the theme background and course blocks in every page preview ([df3b3e9](https://github.com/midhey/averra-cms/commit/df3b3e9feeea5e2fcd2ae973097d39b45307d19d))
* **admin:** verify page and mail changes and refresh access on refusal ([a03f9f5](https://github.com/midhey/averra-cms/commit/a03f9f51a87507052ec664b027697f7e2710700c))
* **admin:** wait for the full list of addresses before moving or removing a page ([0d7c901](https://github.com/midhey/averra-cms/commit/0d7c901d54918a2275f86329a185f58d18596757))
* **api:** build release images from the snapshot and recover completed builds ([1def862](https://github.com/midhey/averra-cms/commit/1def862f17ba1ce24a1e38acb9a07379b5c2a69b))
* **api:** cancel superseded login mail atomically ([da6cdd8](https://github.com/midhey/averra-cms/commit/da6cdd8e686a29e9058536a023468c286a549783))
* **api:** check former addresses and the move right when a page is removed ([d02f11c](https://github.com/midhey/averra-cms/commit/d02f11cb0da21b93f8f16573feebdffefb1714c8))
* **api:** check links to a page or a record inside the transaction that removes it ([8e08ca7](https://github.com/midhey/averra-cms/commit/8e08ca7880ae65d76426a473468c5fbfd9fcc7e8))
* **api:** check the version when a letter text, a script draft or a page revision is discarded or restored ([837e158](https://github.com/midhey/averra-cms/commit/837e158b14409278b4676eac2886bd319a644372))
* **api:** count a delivery attempt only for the message being sent and hand failed ones over to the owners by mail ([92e809e](https://github.com/midhey/averra-cms/commit/92e809eaf76bea21666758250e27474803a4f6a4))
* **api:** do not split emoji when cutting long text ([dbbf99d](https://github.com/midhey/averra-cms/commit/dbbf99db7f272203ba9dd3f64434d8865453944b))
* **api:** finish started requests before closing the database on shutdown ([23baf15](https://github.com/midhey/averra-cms/commit/23baf15ce030c4c79da638fa39ba437415df332a))
* **api:** keep a lead with the page the visitor saw after its address was reused ([1cc23e2](https://github.com/midhey/averra-cms/commit/1cc23e2bfd4ef95543a464ab6ca97030d4bbe24b))
* **api:** keep former record addresses while a record is off the site ([ca3d7f2](https://github.com/midhey/averra-cms/commit/ca3d7f298daae03219247a886bf9450b420e089e))
* **api:** notify owners when all lead deliveries fail ([46ac1bc](https://github.com/midhey/averra-cms/commit/46ac1bc08567ce31adea795344e867d153ec976c))
* **api:** preserve submitted forms and check the versions editors see ([6585b53](https://github.com/midhey/averra-cms/commit/6585b534e7b16f24633e2247bd8947bdb792d30e))
* **api:** restore missing record page templates on start ([c507f12](https://github.com/midhey/averra-cms/commit/c507f125f70c31a186f8c9ee3ca52eee2a5866b8))
* **api:** save and publish only the page the editor has open ([f4a5e17](https://github.com/midhey/averra-cms/commit/f4a5e1759ab256d364a75104783dea5eb0d809aa))
* **api:** validate the complete Ogg Opus voice probe ([c9f7427](https://github.com/midhey/averra-cms/commit/c9f7427c95e1335e606345249c1e06b14700bfed))
* **auth:** count accepted code requests per mailbox even when no letter is sent ([9f82af2](https://github.com/midhey/averra-cms/commit/9f82af29f21a3e2f2ef1d207b30baca322d27df6))
* **auth:** delete expired admin sessions with the hourly cleanup ([283bb65](https://github.com/midhey/averra-cms/commit/283bb655457321e4124aed8ecdfab1435b00cb1a))
* **auth:** keep sign-in codes available when new addresses use up the limit ([40214d2](https://github.com/midhey/averra-cms/commit/40214d2a92aa244e6ef46cd7303b212e9a4c53ea))
* **blocks:** darken the page under the cookie window on dark themes ([214dbda](https://github.com/midhey/averra-cms/commit/214dbda5649814aefaa4a09e85a638dcf1725b74))
* **blocks:** keep a CSS mistake inside its own block ([cd0fbaf](https://github.com/midhey/averra-cms/commit/cd0fbaf9c77f0005fe2f29d558ea15935fcbeacd))
* **blocks:** keep animations whose name starts with two dashes ([659f64c](https://github.com/midhey/averra-cms/commit/659f64ce73e0fbc1ae749fba2e5aa40c3922d3f6))
* **blocks:** keep edits when a block or script changed before publishing ([aa7ed3f](https://github.com/midhey/averra-cms/commit/aa7ed3f2379fef21b0f2691010fc487ed368692b))
* **blocks:** keep the header button in one line next to search on tablets ([02d7241](https://github.com/midhey/averra-cms/commit/02d7241aa3b95e0db83b93f1e1c2ec88ca272b1f))
* **blocks:** keep the header button whole next to search on tablets ([54a721a](https://github.com/midhey/averra-cms/commit/54a721a23541ce51e441879188103f4b7498e3e8))
* **cli:** print database errors of server commands without query values ([38c39ae](https://github.com/midhey/averra-cms/commit/38c39aea16456058af90747baa6255272829d45f))
* close the remaining findings of the repeat review ([8c41759](https://github.com/midhey/averra-cms/commit/8c4175911178591542a38aafa360beefe8228536))
* **content:** keep links when a section is replaced, removed or moved from a redirected address ([72ab4b9](https://github.com/midhey/averra-cms/commit/72ab4b99bddac51c3d4891f820acb064d1aa5ac5))
* **content:** keep working redirects when drafts move and refuse stale address changes ([5fc87b7](https://github.com/midhey/averra-cms/commit/5fc87b70c6e0330482478bf0ca1e16306d55c83d))
* **deploy:** account for the voice image when updating ([6b013ee](https://github.com/midhey/averra-cms/commit/6b013ee2af3e141f11990db76ee30cd8d872a7b3))
* **deploy:** bound every database probe during a rollback ([2e549e9](https://github.com/midhey/averra-cms/commit/2e549e97dcc80e9043f5d1f50c856bd8aa5ba4ea))
* **deploy:** check after an update that the voice service records a phrase ([6c389de](https://github.com/midhey/averra-cms/commit/6c389de35f37789ea8fd587aa18718b76fd462ca))
* **deploy:** check that an external database belongs to this installation ([c5dcbc4](https://github.com/midhey/averra-cms/commit/c5dcbc46e01aeeb41c331080c18dba3fb4178ab8))
* **deploy:** check that every file the database refers to is in the backup ([245ed64](https://github.com/midhey/averra-cms/commit/245ed6476a8e532a77572f1afe9b5da549cf10bc))
* **deploy:** check the external database again when an installation is repeated ([052921d](https://github.com/midhey/averra-cms/commit/052921df02809db9378b212bb2b8c4f4df8f2a71))
* **deploy:** close the pre-release review findings in backups, updates and installation ([e3621b6](https://github.com/midhey/averra-cms/commit/e3621b6d96bae6cc8396b8357065617102791400))
* **deploy:** confirm lesson voice with a recorded phrase ([3e5faca](https://github.com/midhey/averra-cms/commit/3e5faca7afbc0ed30a9a870de7471831513c73ec))
* **deploy:** do not change data when the restore state cannot be written ([d9d3bb8](https://github.com/midhey/averra-cms/commit/d9d3bb8ab2b626ca267daabc0c03933a4cc307c4))
* **deploy:** install the right compose file when run from the install folder ([5948bdc](https://github.com/midhey/averra-cms/commit/5948bdc035b90e74f9414fc0d901dab46304d09d))
* **deploy:** keep a backup valid when media is written during archiving ([0b29a8d](https://github.com/midhey/averra-cms/commit/0b29a8dc2bc6a5f3ad68f5051589f7eeff8e2365))
* **deploy:** keep backups and recovery state consistent across interrupted operations ([b693596](https://github.com/midhey/averra-cms/commit/b69359603036a371b370c53bd0977e87785a768f))
* **deploy:** keep every media file when a failed restore is rolled back ([e963c67](https://github.com/midhey/averra-cms/commit/e963c67861acd3146b97505c190c6542c1ad22b3))
* **deploy:** keep the last complete remote backup until a new one is uploaded ([6d1497f](https://github.com/midhey/averra-cms/commit/6d1497f912bdc45e9324021fdbcea2767ac5095c))
* **deploy:** keep the unfinished restore mark when a repeated restore fails ([5b825fe](https://github.com/midhey/averra-cms/commit/5b825feda1824ab8a0cdc05babfdc42bb7474217))
* **deploy:** leave .env and the database certificate intact when a write fails ([abfaaf1](https://github.com/midhey/averra-cms/commit/abfaaf1cfdaa43d83fe41498a6260ab75dd74acf))
* **deploy:** leave the server consistent after an interrupted or failed step ([35f0044](https://github.com/midhey/averra-cms/commit/35f0044768d563cd586c84df88c0fa0fb014dc98))
* **deploy:** make clearing built sites after a restore a checked step ([7a39851](https://github.com/midhey/averra-cms/commit/7a39851c4c7ea56be21e0f2597f6313840aee454))
* **deploy:** make returning the previous media library restartable ([3802f64](https://github.com/midhey/averra-cms/commit/3802f64e7c255a606007b5cac2bae300e34ee8e6))
* **deploy:** refuse backups and updates while a restore is unfinished ([4f1ffdb](https://github.com/midhey/averra-cms/commit/4f1ffdba5a0fbe65b3419dc73c27ca4663620d83))
* **deploy:** retake a backup when a file appeared and was deleted during the copy ([7714856](https://github.com/midhey/averra-cms/commit/77148565c88b281f10b38dab48767cb1b48e6559))
* **deploy:** retry the rollback when the database drops out midway ([feae5bf](https://github.com/midhey/averra-cms/commit/feae5bf868a0165607096d6e455ab9fb9aca794b))
* **deploy:** stop waiting for a locked table when an external database is rolled back ([4f435e9](https://github.com/midhey/averra-cms/commit/4f435e97ee608ab0b1ca32a2b74bd25a5410e250))
* **deploy:** switch compose files by rename and recover from a failed write ([ae49edb](https://github.com/midhey/averra-cms/commit/ae49edbaea7f089c06649aa4066db755a7db66be))
* **deploy:** wait for the database before rolling an update back ([b8aa46a](https://github.com/midhey/averra-cms/commit/b8aa46ac704bc89a1e5c1ead8d91acfd8ba0a2b3))
* **editor:** recognise your own save after several lost responses ([e4695c9](https://github.com/midhey/averra-cms/commit/e4695c94565e6cc16b4f894be8161e0a0b8b5d05))
* **export:** clean record page templates and refuse a legal document without room for the reminder ([a4b489a](https://github.com/midhey/averra-cms/commit/a4b489a7408afcbab21f36013899462b66919d03))
* **export:** say what the site data export leaves out ([baf96e3](https://github.com/midhey/averra-cms/commit/baf96e39cc97e77c3b1d05b411ee392d3849a385))
* **forms:** clear a number field when its value is removed from outside ([1542e59](https://github.com/midhey/averra-cms/commit/1542e59d72ac6164fd713a102696b23dcd65346c))
* **history:** drop the reload request once the screen has a fresh draft ([4724002](https://github.com/midhey/averra-cms/commit/47240027d6538b9f989c92e0f1741d3360350751))
* **history:** say when a restored version is not on the screen yet ([0ca6fac](https://github.com/midhey/averra-cms/commit/0ca6facd283051db81af0ae9670c9920535232e0))
* **invitations:** keep an owner's pending invitation and queue concurrent ones ([41dd8fa](https://github.com/midhey/averra-cms/commit/41dd8faac72de50e58ef3257762c63df2bd830e9))
* keep record leads, repeater values and list order intact ([c10c592](https://github.com/midhey/averra-cms/commit/c10c5922b5c7476ac8a8bb02bd700b2af08b6f57))
* keep record values when a field returns and stop nested choices from answering themselves ([1ae6ed6](https://github.com/midhey/averra-cms/commit/1ae6ed65f43b08603304a6821aaaaa1945a5eea1))
* keep the site data to the records, labels and photo captions a page shows ([8421f58](https://github.com/midhey/averra-cms/commit/8421f583964381ff53bf4af35311df29632f938d))
* keep the site data to what a page shows and wait for an answer in required choices ([9084650](https://github.com/midhey/averra-cms/commit/90846505a0a20090b1486e38aa7d8334c7f289be))
* keep the site data to what a page shows, clear removed options in records ([00364b2](https://github.com/midhey/averra-cms/commit/00364b2431c0b1ddfe935e97121c0d48c62a5d16))
* keep typed values in the record form, check answers and page saves more strictly ([9a9959a](https://github.com/midhey/averra-cms/commit/9a9959aade13a76874c6eb0938c26e79f70c74d3))
* **leads:** accept long page addresses, keep same-named fields apart in the CSV and return to the right page ([49a6a42](https://github.com/midhey/averra-cms/commit/49a6a426cd7006b8fca149501404b296e12fcfe6))
* **leads:** keep what the visitor filled in and show it in their account ([7246b3d](https://github.com/midhey/averra-cms/commit/7246b3d5684d29dee2bb7d64ff5ac8c5b1abeae2))
* **leads:** rebuild the site once after the update and accept forms of older tabs as unconfirmed guests ([e8bf577](https://github.com/midhey/averra-cms/commit/e8bf577b81fe3b04e3410da59a0cd6c16df38a83))
* **leads:** record the policy address shown to the visitor after the document is moved ([e2301a6](https://github.com/midhey/averra-cms/commit/e2301a60babe9ea1373a4d4efa44b7b6dd05f5b6))
* **leads:** send the visitor back to the address the form came from until another page takes it ([64b1af3](https://github.com/midhey/averra-cms/commit/64b1af3b692cf9062a7f254aa07f8212e420340e))
* **learn:** accept a signed number and a contraction before an adverb in answers ([1779530](https://github.com/midhey/averra-cms/commit/1779530dd2c35d30ee6761d0b9789fa0340676a0))
* **learn:** add experience from a progress file once when two devices merge it ([8784f53](https://github.com/midhey/averra-cms/commit/8784f532dd84773db73aa6de4fa67c8cfabc735a))
* **learn:** compare access and order of lessons when publishing course edits ([2db7d37](https://github.com/midhey/averra-cms/commit/2db7d370de1ef50cabda5dea25bd456a74217e10))
* **learn:** count only answers to the current revision of an exercise ([6f38808](https://github.com/midhey/averra-cms/commit/6f38808bb23bf030910e3d9883da47cf3b631ff4))
* **learn:** delete voice recordings that nothing has needed for a month ([5ef0a18](https://github.com/midhey/averra-cms/commit/5ef0a1854da29c128855edc642e4d574aa591091))
* **learn:** do not keep voice recordings ready when their files are already deleted ([dc4cc05](https://github.com/midhey/averra-cms/commit/dc4cc05fcec92d158d36ab2c81b67e79c6b0acf7))
* **learn:** end the waiting voice queue request when its computer is disconnected ([1edc8a6](https://github.com/midhey/averra-cms/commit/1edc8a6a4e1b150d05a58b2697e08351568fcad9))
* **learn:** find studies recorded by an older version on sign-in ([c855de7](https://github.com/midhey/averra-cms/commit/c855de7406300de28d103c49954ffa492e9fca9e))
* **learn:** finish automatic refunds in the background ([4f5ec3c](https://github.com/midhey/averra-cms/commit/4f5ec3c74f2b56c90b96d4722c72dd9e98bf4bbd))
* **learn:** forget recording failures of disconnected computers ([ea71f57](https://github.com/midhey/averra-cms/commit/ea71f577c1efba2b3a76dd30180fe6a8918a454a))
* **learn:** issue a level certificate when its lessons were passed on different devices ([c5e70b9](https://github.com/midhey/averra-cms/commit/c5e70b9ac9c9a12636035c8433eb993455ffa31c))
* **learn:** keep a level certificate only for lessons the server has accepted ([398fe12](https://github.com/midhey/averra-cms/commit/398fe120d75ccfee589cd466d5d3ab97e572b0bc))
* **learn:** keep a running placement test when a background request fails ([4b3e38f](https://github.com/midhey/averra-cms/commit/4b3e38fcbc0eaf0d1a639eda416d0675b1c2647d))
* **learn:** keep a site account registered while the student was being deleted ([9fd10f7](https://github.com/midhey/averra-cms/commit/9fd10f739d5424563bc6097ed082a23fc02de64b))
* **learn:** keep checked answers when returning to a lesson step ([69801df](https://github.com/midhey/averra-cms/commit/69801df11a74d22e6579a96cea8eacb7a5b10df4))
* **learn:** keep points earned after a file import and resend the import to an older server ([f5da15d](https://github.com/midhey/averra-cms/commit/f5da15d58c9eacbb4f64b48f5b5f99726c58bb25))
* **learn:** keep purchases, access and student progress consistent ([36914c9](https://github.com/midhey/averra-cms/commit/36914c9600ba07fd7b72de6551bd476ff2798c96))
* **learn:** keep recording on the server when one phrase fails ([0c6a1f1](https://github.com/midhey/averra-cms/commit/0c6a1f1077dbfac3848a753ade1a20c2fc734ad5))
* **learn:** keep the author's letter case in the lesson step label ([9ca76c6](https://github.com/midhey/averra-cms/commit/9ca76c618474268d13a5284101df09d54dbe5676))
* **learn:** keep the pass stamp on one line on phones ([6bfe719](https://github.com/midhey/averra-cms/commit/6bfe7195c60868adf33bcab925b9483e26bede9b))
* **learn:** keep the saved text and unsaved edits when a reload fails ([beeb942](https://github.com/midhey/averra-cms/commit/beeb94231911f8b776e73dc460a26f204976a459))
* **learn:** keep the sign of a number and expand short forms by the next word when checking answers ([9b2249d](https://github.com/midhey/averra-cms/commit/9b2249dc79fe8e7816defeb674695a8934df4afb))
* **learn:** keep the start date when access is granted again ([03ef3c3](https://github.com/midhey/averra-cms/commit/03ef3c35bb96d7e75808e5892f52990f93d4fae5))
* **learn:** name a lesson step after its own heading and show it from the top ([6d78035](https://github.com/midhey/averra-cms/commit/6d7803547f5adf6c26bcddc5e7132e81ee24000f))
* **learn:** offer to move guest progress made after a session ends ([90e438a](https://github.com/midhey/averra-cms/commit/90e438ab81f0f18b1aa04c61d2b2f6ebcb8740f8))
* **learn:** pause editing while a fresh draft is loading ([29b0db4](https://github.com/midhey/averra-cms/commit/29b0db4766b87c55a49cc1db92c3471610598ffc))
* **learn:** publish a lesson or course only with the access and order that were on screen ([3f7fe3c](https://github.com/midhey/averra-cms/commit/3f7fe3ce478252876be98bf955ccf495473aa600))
* **learn:** read step headings with Windows line breaks and keep unpaired asterisks ([a157ba0](https://github.com/midhey/averra-cms/commit/a157ba0d35f12a6c387c715c54cc26e243bb2874))
* **learn:** refund a second payment for permanent access that is already bought ([051f01a](https://github.com/midhey/averra-cms/commit/051f01afe404c75551d1935c44d6a8b1b4979467))
* **learn:** refuse a purchase that no longer opens the promised lesson ([2ffdb73](https://github.com/midhey/averra-cms/commit/2ffdb7318c655a036159ee6d707ef0b6665112f3))
* **learn:** report failed phrases again after the server restarts ([52f8365](https://github.com/midhey/averra-cms/commit/52f836546aeee62d88462aa839912d8de923dc0e))
* **learn:** restore the words a student picked when returning to a word order exercise ([3c3cf56](https://github.com/midhey/averra-cms/commit/3c3cf56bd47fd5ab658d0f46b9353240ab9785e8))
* **learn:** save the first visited materials for offline use ([cba7178](https://github.com/midhey/averra-cms/commit/cba7178218c36fdd6dedd1a233965124dd4af780))
* **learn:** sell only what the buyer saw in the offer ([9774f8f](https://github.com/midhey/averra-cms/commit/9774f8fd1177d16dd9aeaae03cb4e22e83e6f16f))
* **learn:** send sale letters when a partial refund arrives before the payment notice ([174f32f](https://github.com/midhey/averra-cms/commit/174f32f595eb65104565bdf35f0d5c9e9742e9ab))
* **learn:** show the saved article and test bank when reloading them fails ([0dd2dbc](https://github.com/midhey/averra-cms/commit/0dd2dbc4c89b2ede6948564b62671bcaf42b4ab1))
* **learn:** show which phrases were not recorded and why ([cd0d758](https://github.com/midhey/averra-cms/commit/cd0d7584b4019a8cf1602c4dc88b3dbaa69ce59b))
* **learn:** stop the refund check between payments on shutdown ([1f522e6](https://github.com/midhey/averra-cms/commit/1f522e6f22423c9466f29cd26d5b4f9230437fab))
* **learn:** stop the voice connector from re-recording failed phrases ([dba09e1](https://github.com/midhey/averra-cms/commit/dba09e1b3fff603d1fda4d6e924a12e5d7504424))
* **learn:** treat a minus sign before a number as part of the answer ([76061d1](https://github.com/midhey/averra-cms/commit/76061d1e9420216f3ce04d2c673b128804fe8121))
* **learn:** wait for a course change before opening access for a payment ([30fda4e](https://github.com/midhey/averra-cms/commit/30fda4ee047eee5aacd4a3a75a5487964d922b43))
* **learn:** warn before a unit leaves a module that students paid for ([f5eeecb](https://github.com/midhey/averra-cms/commit/f5eeecb47025aebfeca87b49497892e38452d901))
* let only the owner change the record page template ([3a6cd19](https://github.com/midhey/averra-cms/commit/3a6cd197c8e45b42b8ced8316b73064f6323d8e4))
* **mail:** drop queued sign-in code mails when a new code is issued ([81662b8](https://github.com/midhey/averra-cms/commit/81662b8afb7c986e8a45fb18182e777920531ffa))
* **mail:** give a server that did not confirm a letter time to recover ([1726a1a](https://github.com/midhey/averra-cms/commit/1726a1a552ce5a5f6f5e941091abf17e476aac58))
* **mail:** keep other letters moving when the server drops one of them ([82f002d](https://github.com/midhey/averra-cms/commit/82f002de5231703ba00f936dd6d372b2d406e4e4))
* **mail:** require the draft version when a token discards a mail draft ([6649181](https://github.com/midhey/averra-cms/commit/6649181d5b746d3fc569d8222a4ed3e7a4a4e3d9))
* **mcp:** answer correctly on a client installation ([9b200da](https://github.com/midhey/averra-cms/commit/9b200daa336f4d7443ee7fbd9bd10d4878882ffb))
* **mcp:** finish the sentence in the save_draft next step ([4ce66af](https://github.com/midhey/averra-cms/commit/4ce66af9b0b467ec8f1849b2527f7e4117ddf25f))
* **media:** keep an image that is being placed while someone deletes it ([2fe6d86](https://github.com/midhey/averra-cms/commit/2fe6d869e58e1ae7998826d146a0e20759196d83))
* **media:** name the cabinet logo and course covers as places a picture is used ([eb3fe15](https://github.com/midhey/averra-cms/commit/eb3fe15785dcfbd4e8c4d1aab4a1efd63102e84f))
* never give a replaced repeater item the hidden value of the removed one ([67d67e0](https://github.com/midhey/averra-cms/commit/67d67e03b17aea05cc9965093ae96fe129e41b9c))
* **publish:** build large record catalogues file by file and keep a finished build finished when the journal is unavailable ([336b0c6](https://github.com/midhey/averra-cms/commit/336b0c6753dd834ead23aff29e99c7975ec04a81))
* **publish:** keep images that were replaced while the site was building ([0892ad6](https://github.com/midhey/averra-cms/commit/0892ad633805f62e67272a2dba8bb0bb93bdb9f4))
* **publish:** keep the last successful build in the build log ([c39aef1](https://github.com/midhey/averra-cms/commit/c39aef1b8ee1632f242a9257b6ed895130462337))
* **records:** keep page identities, published links and record edits consistent ([450b70e](https://github.com/midhey/averra-cms/commit/450b70e064366f350ca0579f3eda5df23a3f6cf9))
* **records:** keep the key of a removed field for its own kind and drop deleted pictures from returned fields ([5bd7703](https://github.com/midhey/averra-cms/commit/5bd77035e6aa3fa37c0203bcd11e48e0f4817922))
* **records:** leave a field label out of the public snapshot when the page shows only the value ([9179c86](https://github.com/midhey/averra-cms/commit/9179c865abf3b48bbfae47cc5503fb1881a4b6f1))
* **records:** preserve field references and validate imported record addresses ([de98d8e](https://github.com/midhey/averra-cms/commit/de98d8ee7fd3b602423acdaf9befca1d6faf850f))
* **records:** remember every removed field of a full group ([0251999](https://github.com/midhey/averra-cms/commit/025199923c9c6c3f55c65a638013e53dce1420fc))
* **records:** show an edit that was not saved because its field left the type ([b6a7583](https://github.com/midhey/averra-cms/commit/b6a75838f3fef53da9948adaa3a283f43037ef90))
* **renderer:** index only the record fields each page and card shows ([481f5f1](https://github.com/midhey/averra-cms/commit/481f5f1fb4401404cb852ba5e6f2cd55357b21f6))
* **renderer:** index only visible record prices and the full short text ([9dff4a0](https://github.com/midhey/averra-cms/commit/9dff4a0f9033f9d236f496ce706e7739234fb802))
* **renderer:** keep existing /search pages indexed while site search is off ([519f791](https://github.com/midhey/averra-cms/commit/519f7919b96e8a9cd783c10a5d1ab3a0c7776314))
* **schema:** accept stored page content in the breadcrumb rule ([6e2acbb](https://github.com/midhey/averra-cms/commit/6e2acbba0c5588db3a26c2af896230b5179ca4ba))
* **schema:** name the nested page when its address is taken on section removal ([318f31e](https://github.com/midhey/averra-cms/commit/318f31ec48911912f2c5b574da49343f7f1e0b1b))
* **schema:** never list a record on its own page ([204e14a](https://github.com/midhey/averra-cms/commit/204e14acdfd64b6d90cf5a7012b185d2a5ae6fd5))
* **schema:** say in plain words what is wrong with a mistyped number or a missing text ([82d75c0](https://github.com/midhey/averra-cms/commit/82d75c01d1d321c11ce6eb0bd5b41709f49a91e5))
* **seo:** keep a page in the sitemap when its canonical spells the domain differently ([1b638f9](https://github.com/midhey/averra-cms/commit/1b638f918fb27797450e219ec5ed6f5343ed7a0a))
* **settings:** keep settings that someone else saved while the form was open ([bbc6f99](https://github.com/midhey/averra-cms/commit/bbc6f994a4cc02d0b208636c1c352520717098b2))
* share one visibility rule between the site data and the search index ([153d7d6](https://github.com/midhey/averra-cms/commit/153d7d6f470105608953096e6813e58e4c8068c1))
* show breadcrumbs on record sections and promise the service field only when services exist ([da20733](https://github.com/midhey/averra-cms/commit/da207334d219482246b231ea1963929f3dc35396))
* **site:** copy release images by the snapshot the pages were built from ([8f0bdc0](https://github.com/midhey/averra-cms/commit/8f0bdc0d801da3ba5ed5342392d6a8b242d1079a))
* **site:** keep menu anchors in step with the rendered page when a custom block holds the h1 ([93f0639](https://github.com/midhey/averra-cms/commit/93f063970d98a4653dd969adddec30ad37d8777e))
* **site:** never show a non-zero record number as zero ([d2aa6be](https://github.com/midhey/averra-cms/commit/d2aa6be3c1cae5bc22c63e5ab98f27fd96b32a62))
* **site:** recognise a document link with dot segments before deleting the page ([dd2e433](https://github.com/midhey/averra-cms/commit/dd2e4334daca3bade061ddf3b9ac991a18c8b957))
* **site:** record a published build as succeeded when the API restarts before saving its result ([65d7830](https://github.com/midhey/averra-cms/commit/65d78309c4a3b31d3ca0e99588f306f9e03c6a80))
* **site:** return the visitor to the record the form belongs to after repeated moves ([dfe2a04](https://github.com/midhey/averra-cms/commit/dfe2a0412aa7d14df4e2e6fe666eed62a173c474))
* **site:** show a clean window form after a request finished while the window was closed ([2a1f6a7](https://github.com/midhey/averra-cms/commit/2a1f6a7294bf287334f87387f6147ce42494f9da))
* **sites:** read the site snapshot in one transaction and recognise form documents by the full site address ([361f983](https://github.com/midhey/averra-cms/commit/361f9836baae286a622088d7b58060460889afef))
* **site:** windows from record fields, empty record lists, search and sitemap ([171a13b](https://github.com/midhey/averra-cms/commit/171a13b04cb4ae19f3a3e2cb5e8e4eefd55c5f24))
* **template:** export a site whose organisation details sit in short fields ([04ea61d](https://github.com/midhey/averra-cms/commit/04ea61d323600a4c8c12d3829b7aa9f2dd6cf3d9))
* **template:** import pictures stored larger than the upload limit ([7240884](https://github.com/midhey/averra-cms/commit/724088446738ceb3ad691330ab63001ecc0698e1))
* **template:** treat fields of own blocks as plain text on export ([ae13fbd](https://github.com/midhey/averra-cms/commit/ae13fbdc49394a155496ddbef1415ac93c5c78bc))
* **theme:** keep own theme settings when a ready-made theme is picked ([2ee36b4](https://github.com/midhey/averra-cms/commit/2ee36b4c98c0cf010c7eb2e037be33821b03ce7b))
* **ui:** declare the long field row count and rebuild the generated page styles ([bf21084](https://github.com/midhey/averra-cms/commit/bf210841c0bcba20177b9a44813f7c3b763340ed))


### Performance Improvements

* **learn:** read only the needed answers for the student list and overview ([8242334](https://github.com/midhey/averra-cms/commit/824233491978cc56791c2ca2b4d71bebad675e1b))

## [0.21.0](https://github.com/midhey/averra-cms/compare/v0.20.0...v0.21.0) (2026-12-24)


### Features

* **admin:** collapsible groups in the sidebar menu ([af3de69](https://github.com/midhey/averra-cms/commit/af3de691af6eed2d176c6bc5dc7eaf6a1f183093))


### Bug Fixes

* open sites and the student cabinet on iPhones with iOS 15.4 and later ([0c89d45](https://github.com/midhey/averra-cms/commit/0c89d45c3615dd87cb97bf8b6b3600f7b514d67d))

## [0.20.0](https://github.com/midhey/averra-cms/compare/v0.19.2...v0.20.0) (2026-12-22)


### Features

* sign in to the site account area with a passkey ([f98520f](https://github.com/midhey/averra-cms/commit/f98520fe82771912bce2511ae5701cd660b3a052))
* visitor account area on the site with email code sign-in ([9d9c76b](https://github.com/midhey/averra-cms/commit/9d9c76bf6a92a32a5ff6d80725778f0dcc728cd0))

## [0.19.2](https://github.com/midhey/averra-cms/compare/v0.19.1...v0.19.2) (2026-12-21)


### Bug Fixes

* **status:** stop counting expired-link mail once mail works again ([b9edb1f](https://github.com/midhey/averra-cms/commit/b9edb1fd2bb679e46b70726204ebe147c0862106))

## [0.19.1](https://github.com/midhey/averra-cms/compare/v0.19.0...v0.19.1) (2026-12-21)


### Bug Fixes

* **learn:** course page regressions found in the 0.19.0 audit ([9221dba](https://github.com/midhey/averra-cms/commit/9221dba94133b8d196fafc1b68a2b708f2ccc743))
* **learn:** course page regressions found in the 0.19.0 audit ([18488d3](https://github.com/midhey/averra-cms/commit/18488d3802ba29d80affea47f8a8e6362e612ef4))

## [0.19.0](https://github.com/midhey/averra-cms/compare/v0.18.0...v0.19.0) (2026-12-21)


### Features

* **learn:** course program page in the cabinet notebook style ([4ccd2b7](https://github.com/midhey/averra-cms/commit/4ccd2b79f481a86c684556d90804aa5566d83103))
* **learn:** course program page in the cabinet notebook style ([755a3a8](https://github.com/midhey/averra-cms/commit/755a3a8f6e59cf25bbc6b7788ab6719005b8a8d4))


### Bug Fixes

* **learn:** stop empty status regions from pushing cabinet pages down ([ae4ae40](https://github.com/midhey/averra-cms/commit/ae4ae40db569d387f8551f7631783a7202108813))
* **learn:** stop empty status regions from pushing cabinet pages down ([1e50cde](https://github.com/midhey/averra-cms/commit/1e50cde1b97bd9844654e24a07b78e78d579053f))

## [0.18.0](https://github.com/midhey/averra-cms/compare/v0.17.0...v0.18.0) (2026-12-20)


### Features

* **admin:** offer removing a member's notification recipients when disabling or demoting ([4833fdf](https://github.com/midhey/averra-cms/commit/4833fdfcfa48de88535f33a3de7b676605e496c8)), closes [#54](https://github.com/midhey/averra-cms/issues/54)
* **api:** cap visitor lead confirmations per day and start new sites with them off ([a9acac3](https://github.com/midhey/averra-cms/commit/a9acac3156223a47b2143d367ca0eefa923abd85)), closes [#55](https://github.com/midhey/averra-cms/issues/55)
* **api:** keep a reserve of login codes for existing students and warn owners at 80% ([78f2d83](https://github.com/midhey/averra-cms/commit/78f2d8356a601eaea45cd7b770d461b66ef7d09f)), closes [#55](https://github.com/midhey/averra-cms/issues/55)
* **api:** mail owners leads that a dead Telegram chat no longer accepts ([4ab864a](https://github.com/midhey/averra-cms/commit/4ab864ab5f5a50cb8df76c88e3c90b9b43273f80)), closes [#55](https://github.com/midhey/averra-cms/issues/55)
* **api:** require a draft version from API tokens when saving drafts ([dc388a6](https://github.com/midhey/averra-cms/commit/dc388a6b953da809fefe02015f024829194bd012)), closes [#57](https://github.com/midhey/averra-cms/issues/57)
* **blocks:** one Button master for site buttons, header button shape applies to all ([c295318](https://github.com/midhey/averra-cms/commit/c295318de5564b3fb1deb1b1667a35d0bf7d1867)), closes [#66](https://github.com/midhey/averra-cms/issues/66)
* fix the 19.12 logic and components audit ([f6bf812](https://github.com/midhey/averra-cms/commit/f6bf812c23c89c4fefdfe0eeb88f0b2eaa1bad1e))
* **learn:** account for partial refunds made in the provider dashboard ([9a050c2](https://github.com/midhey/averra-cms/commit/9a050c212de6cd01e0cdb7d5d189009e356deb52)), closes [#59](https://github.com/midhey/averra-cms/issues/59)
* **learn:** let the owner check a pending payment with the provider from Sales ([a89c90d](https://github.com/midhey/averra-cms/commit/a89c90dc94013d985c59ad8ba5ef8359541e9726)), closes [#59](https://github.com/midhey/averra-cms/issues/59)
* **learn:** rebuild the site after a course on a landing page is published ([187839d](https://github.com/midhey/averra-cms/commit/187839da3a749079734c35955618c79b70cedd94)), closes [#60](https://github.com/midhey/averra-cms/issues/60)
* **learn:** warn about paid access before deleting a unit and mark products that no longer sell ([bb3e87a](https://github.com/midhey/averra-cms/commit/bb3e87aec7d358163e0cb9cb24e47a883f2aedc0)), closes [#59](https://github.com/midhey/averra-cms/issues/59)
* **seo:** hide window pages from search engines by default ([d6d4f22](https://github.com/midhey/averra-cms/commit/d6d4f22590c5d703c55a4d8a5256d8e6ddffd56e)), closes [#60](https://github.com/midhey/averra-cms/issues/60)
* **seo:** match redirects case-insensitively for Latin letters ([4dbbebd](https://github.com/midhey/averra-cms/commit/4dbbebde51ed9f7aef8aed4c23bcced5c62f68ab)), closes [#60](https://github.com/midhey/averra-cms/issues/60)


### Bug Fixes

* **admin:** announce warnings that appear after a choice and reuse InlineAlert for saved notices ([a85948b](https://github.com/midhey/averra-cms/commit/a85948b8ba0ca326d8209db714272b96b300d03f)), closes [#62](https://github.com/midhey/averra-cms/issues/62)
* **admin:** block clicks on aria-disabled buttons in the master components ([a5067a9](https://github.com/midhey/averra-cms/commit/a5067a908457efe55d46187a4565d1d7386c0a6e)), closes [#62](https://github.com/midhey/averra-cms/issues/62)
* **admin:** draw the Averra mark as the SVG logo instead of a letter ([fa5bc8d](https://github.com/midhey/averra-cms/commit/fa5bc8d26bab5fb45fa941bd18d1c816557627cb)), closes [#63](https://github.com/midhey/averra-cms/issues/63)
* **admin:** keep pressed buttons focusable while their request runs ([9cd1b4a](https://github.com/midhey/averra-cms/commit/9cd1b4a4cc159bb51e6bdc446fb4981ea86f3221)), closes [#62](https://github.com/midhey/averra-cms/issues/62)
* **admin:** move focus to a neighbour after removing a custom block field ([c7be23e](https://github.com/midhey/averra-cms/commit/c7be23e3f9daa56c3c9b8cdf84e36724a6a8262c)), closes [#62](https://github.com/midhey/averra-cms/issues/62)
* **admin:** offer ways out of draft conflicts in learn editors ([2b92016](https://github.com/midhey/averra-cms/commit/2b9201662fc20835a590c9624e9fe7503e88f7e3)), closes [#57](https://github.com/midhey/averra-cms/issues/57)
* **admin:** retry "save as new page" into the copy it already created ([80dfd28](https://github.com/midhey/averra-cms/commit/80dfd28d0858b798ac93f017978e9e1c1b4043bb)), closes [#57](https://github.com/midhey/averra-cms/issues/57)
* **admin:** show custom block history like every other history ([e7edf68](https://github.com/midhey/averra-cms/commit/e7edf6871278671add41711b9387f23ffe2f1d5a)), closes [#63](https://github.com/midhey/averra-cms/issues/63)
* **admin:** tell screen readers that external links open a new tab ([17d8bc9](https://github.com/midhey/averra-cms/commit/17d8bc9674d8717fe1a21b02871134e32b13a91a)), closes [#63](https://github.com/midhey/averra-cms/issues/63)
* **api:** keep the mail worker paused after a server failure until retry or new settings ([074e12f](https://github.com/midhey/averra-cms/commit/074e12f61bf7712ab9f9fa1bca2ebf879cb3da6f)), closes [#55](https://github.com/midhey/averra-cms/issues/55)
* **api:** reject leads from a form block hidden on the site ([51fd706](https://github.com/midhey/averra-cms/commit/51fd70625608d1efea3841ddc67d878618712485)), closes [#55](https://github.com/midhey/averra-cms/issues/55)
* **api:** show API tokens only the author type, never people's names ([865c0b3](https://github.com/midhey/averra-cms/commit/865c0b3fb9fa5d49bd9f40ef461470f56018ecaa)), closes [#54](https://github.com/midhey/averra-cms/issues/54)
* **blocks:** give a window form a new submission key after it is sent and closed ([4fad28e](https://github.com/midhey/averra-cms/commit/4fad28e5f990e133612ffc145b53aa9d9b63e24d)), closes [#55](https://github.com/midhey/averra-cms/issues/55)
* **blocks:** use one site accordion for FAQ and the course programme ([c6b1ef3](https://github.com/midhey/averra-cms/commit/c6b1ef3e1947bc4e434d7ef6d0c18f0f2d80b47c)), closes [#66](https://github.com/midhey/averra-cms/issues/66)
* keep phone answer options 52 px, clear redirects before deleting documents in the example, match the right status in cookies e2e ([21f2ca0](https://github.com/midhey/averra-cms/commit/21f2ca0a09f590e96ed9067e6c18f3517846d5c4))
* **learn:** bound student data on the server and skip locked progress without a grant ([3487476](https://github.com/midhey/averra-cms/commit/34874760fe67332fce3cbefe5397264a24374c42)), closes [#58](https://github.com/midhey/averra-cms/issues/58)
* **learn:** build the payment page CSS from a shared message page stylesheet ([6bf752a](https://github.com/midhey/averra-cms/commit/6bf752a1c4fda61db5d9c48d3f11a308d368ba37)), closes [#65](https://github.com/midhey/averra-cms/issues/65)
* **learn:** check draft versions on course restore, settings and bulk publish ([8855aaf](https://github.com/midhey/averra-cms/commit/8855aaf8cdea75674912d01ed6dcbbc4e9b000f4)), closes [#57](https://github.com/midhey/averra-cms/issues/57)
* **learn:** check the price and term the student saw and refuse lifetime access over lifetime access ([bede2ed](https://github.com/midhey/averra-cms/commit/bede2eda5f30a8dbcb0c7caf2e6b9781a592dfd5)), closes [#59](https://github.com/midhey/averra-cms/issues/59)
* **learn:** count sales months and show sale times in Moscow time ([7dde300](https://github.com/midhey/averra-cms/commit/7dde3005c11665c2ce3279d8abf3b5d02e114fb3)), closes [#59](https://github.com/midhey/averra-cms/issues/59)
* **learn:** keep the cabinet queue moving and tell the student about unsaved records ([51846b9](https://github.com/midhey/averra-cms/commit/51846b9c3f5c50648ee61d0f1d39f1fe4b186c99)), closes [#58](https://github.com/midhey/averra-cms/issues/58)
* **learn:** keep the focus ring visible on accent-filled cards ([50fb581](https://github.com/midhey/averra-cms/commit/50fb581ee7ffa81cd192ca8836c56fd9a91d1c46)), closes [#61](https://github.com/midhey/averra-cms/issues/61)
* **learn:** pick the cabinet highlight, accent labels and muted text by contrast ([52a5f6c](https://github.com/midhey/averra-cms/commit/52a5f6c30e42de28fa1b5534c6fe34f13373bb80)), closes [#61](https://github.com/midhey/averra-cms/issues/61)
* **learn:** pick the home hero and all courses link sizes through master props ([0477a78](https://github.com/midhey/averra-cms/commit/0477a78477cc1c09aae507da1d1ed5e47b08d006)), closes [#64](https://github.com/midhey/averra-cms/issues/64)
* **learn:** recolour sticker inks together with the plain home style ([4a2cc9b](https://github.com/midhey/averra-cms/commit/4a2cc9b5ae91d52b0ff63e303e65d8bb64d8d506)), closes [#61](https://github.com/midhey/averra-cms/issues/61)
* **learn:** refuse to refund a test payment once live shop keys are configured ([a707162](https://github.com/midhey/averra-cms/commit/a707162b491972f7458b298dc1a54be68b322a76)), closes [#59](https://github.com/midhey/averra-cms/issues/59)
* **learn:** retry a reserved automatic refund when the payment is polled again ([a422b7d](https://github.com/midhey/averra-cms/commit/a422b7dadb45d1e86e93860e73a1e58c53482a07)), closes [#59](https://github.com/midhey/averra-cms/issues/59)
* **learn:** show cabinet notices and errors through InlineAlert and EmptyState ([191c128](https://github.com/midhey/averra-cms/commit/191c12836c599a98460342dfcd5a3ee818fa0469)), closes [#64](https://github.com/midhey/averra-cms/issues/64)
* **learn:** size the word list listen and delete buttons through the master ([ced6199](https://github.com/midhey/averra-cms/commit/ced6199e6cc0c1e7632931fba4f00391555e6874)), closes [#64](https://github.com/midhey/averra-cms/issues/64)
* **learn:** treat a progress file as a snapshot when merging with the account ([94d8f42](https://github.com/midhey/averra-cms/commit/94d8f42feb1cdfde6fb48fa189a2c7b69a6ceefe)), closes [#58](https://github.com/midhey/averra-cms/issues/58)
* **mcp:** refuse a blind draft save when the draft already has a version ([9576351](https://github.com/midhey/averra-cms/commit/95763515ab89f80fc5f35dd8ad7e917f25bb3812)), closes [#57](https://github.com/midhey/averra-cms/issues/57)
* **members:** revoke what a disabled or demoted member issued and check role changes under lock ([e518557](https://github.com/midhey/averra-cms/commit/e5185572cecbc627bc59fa76f377fdfe2d23106f)), closes [#54](https://github.com/midhey/averra-cms/issues/54)
* **publish:** show what the renderer left out of a successful build ([50bf653](https://github.com/midhey/averra-cms/commit/50bf653043c96e20beb2fa89b46312f6564082f1)), closes [#60](https://github.com/midhey/averra-cms/issues/60)
* reconcile audit branches: imported progress, token saves, MCP versions, wrong pair marker, header height, regenerated CSS ([1b41854](https://github.com/midhey/averra-cms/commit/1b418544a535766bcf3fb1432a8118fcb0fd0f0a))
* **sites:** refuse to delete a page that a redirect points to ([70d33aa](https://github.com/midhey/averra-cms/commit/70d33aa46e0a4eb35ca4cd9ad41bbdfe47776431)), closes [#60](https://github.com/midhey/averra-cms/issues/60)
* **sites:** serve only custom block definitions used on the site ([5a32a5c](https://github.com/midhey/averra-cms/commit/5a32a5c0616eb84d2ff788dfa5c21da7ce733e24)), closes [#60](https://github.com/midhey/averra-cms/issues/60)
* **theme:** cast shadows and the window backdrop in black on dark themes ([ec685e0](https://github.com/midhey/averra-cms/commit/ec685e060065bfbd320cc0ed4b58313a460137d0)), closes [#61](https://github.com/midhey/averra-cms/issues/61)
* type the merged tests and slots after combining audit branches ([f604b02](https://github.com/midhey/averra-cms/commit/f604b02bdf05804a28157d77f632ae8b3e946a87))
* **ui:** put reference and block screen widths on the kit scale ([96df6e1](https://github.com/midhey/averra-cms/commit/96df6e1c86678c431db47e18e6ea7e0ab24efb28)), closes [#66](https://github.com/midhey/averra-cms/issues/66)

## [0.17.0](https://github.com/midhey/averra-cms/compare/v0.16.1...v0.17.0) (2026-12-19)


### Features

* **admin:** fit the desktop editor preview to the column with a 100 % toggle ([b468927](https://github.com/midhey/averra-cms/commit/b468927eb1ad6ef948fa23f62fca72e74f7bbd26))
* **admin:** keep edits on a page draft conflict: save over or as a new page ([ace0a5d](https://github.com/midhey/averra-cms/commit/ace0a5d315c0cdd9dd9c5fa785b088055e4f2dc5))
* **admin:** send draft versions from theme, header, footer, script, blocks, mail and learn ([fd8bb4b](https://github.com/midhey/averra-cms/commit/fd8bb4b6b243d696a5603674a2671fb2e6d0257d))
* **admin:** set up progress import in cabinet settings ([7a7247e](https://github.com/midhey/averra-cms/commit/7a7247e58d76ee90b3f52acda7237eec2da1776e))
* **api:** check draft versions for theme, header, footer, site script, custom blocks and mail ([1bc87bc](https://github.com/midhey/averra-cms/commit/1bc87bc5f12e88b7f1a63b08897f50f652fb4f72))
* audit steps 10–15, 17–19 (draft versions, a11y, master components, perf, e2e) ([07f9fc7](https://github.com/midhey/averra-cms/commit/07f9fc7d448790eb79157752b148bad06e638163))
* **blocks:** let editors mark a block image as decorative ([08ffff2](https://github.com/midhey/averra-cms/commit/08ffff22e4b99331db4458cc3a4d71f2e0e0347f))
* **deploy:** close SSH password login and optionally mask qemu-guest-agent ([3064974](https://github.com/midhey/averra-cms/commit/30649744eec91dd2c6833c9e573bfe1a5d9d55b9))
* **deploy:** close SSH password login and optionally mask qemu-guest-agent ([aeb96f5](https://github.com/midhey/averra-cms/commit/aeb96f512d2d31740f3aa77dc11586e567693497))
* finish the December audit (install re-run, restore journal, master components, a11y, component tests) ([1383665](https://github.com/midhey/averra-cms/commit/138366564a435a7499af4e09ee1f6e29881dd85a))
* **learn:** check draft versions of reference articles, placement bank and units ([d85c404](https://github.com/midhey/averra-cms/commit/d85c4049ce64725723c710bae2dac4e0a4e238d5))
* **learn:** enable progress import from other apps by cabinet setting ([e01d8df](https://github.com/midhey/averra-cms/commit/e01d8df48cee4d621f069b6f1970968920ba588f))
* **learn:** pick import format and course slugs in learn:import ([43c7489](https://github.com/midhey/averra-cms/commit/43c7489e901cf4ae013531644cfd604ed8c0cbc5))
* **mcp:** require the draft version in save and publish tools ([ad03b6f](https://github.com/midhey/averra-cms/commit/ad03b6f656305d239508d4a9d5fe573c6c340390))
* **status:** show the previous database of an own-database restore ([96079af](https://github.com/midhey/averra-cms/commit/96079af8898d3bafe31e32dc1d67e29f55d8d2e4))


### Bug Fixes

* **admin:** build every tab title as screen, site and app with one helper ([49aed84](https://github.com/midhey/averra-cms/commit/49aed84c9d596e3553986a68eff5461325f305ca))
* **admin:** give every admin link the theme link style with a hover state ([aa5b4d8](https://github.com/midhey/averra-cms/commit/aa5b4d8eb061a3ac4ff5336a68bff47f0a5560f1))
* **admin:** highlight the selected version in course, unit and lesson history ([6506def](https://github.com/midhey/averra-cms/commit/6506defaba514bbcc40930599243c27e6a47093d))
* **admin:** keep focus in the header menu editor after removing an item ([367f3e6](https://github.com/midhey/averra-cms/commit/367f3e6d345b2b03b15c998fde548188b1c8745e))
* **admin:** keep focus when an item is removed or a pressed button is busy ([4545b51](https://github.com/midhey/averra-cms/commit/4545b510c12e2d815b8a24359b9ca4625ace2c3b))
* **admin:** keep pressed buttons focusable while busy or after saving ([29d913d](https://github.com/midhey/averra-cms/commit/29d913dc021a0e293ae0e97d987c78d62a288b3c))
* **admin:** let the site script screen use the full work area with the preview beside the code ([58288e1](https://github.com/midhey/averra-cms/commit/58288e1377452dbf9c0b55deeb2c302edb2b1916))
* **admin:** move focus to a neighbour after removing an item ([e8ae6b2](https://github.com/midhey/averra-cms/commit/e8ae6b23089a09af1c69a60be819774d3dc8ebba))
* **admin:** move focus to the new screen heading after navigation ([24f903b](https://github.com/midhey/averra-cms/commit/24f903b51ce3848e87694195395c585a18651244))
* **admin:** offer only a fresh load on a restore conflict, keep saved import courses while loading, keep the focused question open ([59dd2e3](https://github.com/midhey/averra-cms/commit/59dd2e3efc3351c9d551b1480ca4eaf063b9d8c4))
* **admin:** offer the fresh draft when restoring from history hits a conflict ([333cf6b](https://github.com/midhey/averra-cms/commit/333cf6b7a4a172d7890e43f5467eb112e3d86676))
* **admin:** refresh the member's site access on every navigation so a changed role shows at once ([bca6243](https://github.com/midhey/averra-cms/commit/bca62431e9c340f5a5580db54986a2432a32795b))
* **api:** drop query strings from the request log ([1767fcf](https://github.com/midhey/averra-cms/commit/1767fcf16257403b387b3de78c404d8e598bd4b0))
* **auth:** stop storing client IP in admin and student sessions ([7453e22](https://github.com/midhey/averra-cms/commit/7453e2202b13d742fb0c0ec0c492f810afee5716))
* **auth:** use a __Host- session cookie for the admin in production ([cdfe44e](https://github.com/midhey/averra-cms/commit/cdfe44ebe720f93ab8f6c0e0fcfaecb2a38e20dc))
* **blocks:** keep focus visible around the cookie notice, form and sticky header ([4f7fbab](https://github.com/midhey/averra-cms/commit/4f7fbabf9f2ebb4ce2ae0555e46c8ae41a5a4eea))
* **deploy:** journal own-database restore and keep previous data ([b96a5f9](https://github.com/midhey/averra-cms/commit/b96a5f90b1d0b3fa8483bc55c3076abae2a52c5f))
* **deploy:** keep the last good backup and check disk space first ([e506c7d](https://github.com/midhey/averra-cms/commit/e506c7d4075d51be49aebf2c474f87d2248ffb08))
* **deploy:** keep the last good backup, check disk space and rotate logs ([af776ff](https://github.com/midhey/averra-cms/commit/af776ff894a4f0b7fb7dca529beb048ad2bd6a5a))
* **deploy:** re-check the version under the lock, keep docker.io and compose from Ubuntu, let rollback recover a half-swapped database ([baec66f](https://github.com/midhey/averra-cms/commit/baec66fa1c70817671bbe0f2b6d6b96d4660f9a6))
* **deploy:** refuse an install dir that would break systemd units ([3e4479e](https://github.com/midhey/averra-cms/commit/3e4479eaa1931b5a6a99a3978b32009baeb042fe))
* **deploy:** refuse install.sh re-run on a working install ([fc990e2](https://github.com/midhey/averra-cms/commit/fc990e2d0bdad5f29bd6eb3665b3b015994da8ba))
* **deploy:** rotate container logs ([0d9123c](https://github.com/midhey/averra-cms/commit/0d9123c88fa679a13bb9d4597b998710fdfed58d))
* keep focus in the learner cabinet and refresh member access on navigation ([3716d03](https://github.com/midhey/averra-cms/commit/3716d036705b6d86a5d451f1419cef631c6a4444))
* keep the editor error type after the draft conflict guard and type e2e animation waits ([f15667b](https://github.com/midhey/averra-cms/commit/f15667b7e639e44d897cc309e6342f9817d65214))
* **leads:** do not save repeated form submissions twice ([9340960](https://github.com/midhey/averra-cms/commit/93409603d9bf50e679ca8a1eae27fbb8c6a76a1a))
* **leads:** record the consent of the page version the visitor saw ([50610f6](https://github.com/midhey/averra-cms/commit/50610f63fe3a9843ca5bc05cf42e22e2bcc0fc14))
* **leads:** show the no-JS form result page in the site theme ([e394390](https://github.com/midhey/averra-cms/commit/e3943909002ac080e89881dcb4f8ff09adaf109d))
* **learn:** add learn.history and check the draft revision on lesson restore ([90b37da](https://github.com/midhey/averra-cms/commit/90b37da919199c5c05ce82412bd837a71c30554d))
* **learn:** answer guests on the cabinet state route without a 401 ([da2c415](https://github.com/midhey/averra-cms/commit/da2c415421361b8f78978229bf539704750b46c5))
* **learn:** apply a pending lesson lock when an editor publishes ([3a07164](https://github.com/midhey/averra-cms/commit/3a07164cbd0ecf2acd0196cb9bd2167d0154ea39))
* **learn:** cap daily login codes and invitations sent from the site mailbox ([c1477ad](https://github.com/midhey/averra-cms/commit/c1477ad0490b21d378124460111c5b649a9d07fd))
* **learn:** cap stored answer attempts per student and day ([94b0ee0](https://github.com/midhey/averra-cms/commit/94b0ee030a592aee60d28d0936376f877020e577))
* **learn:** cap student vocabulary and stats, expire sync receipts ([4bdc94e](https://github.com/midhey/averra-cms/commit/4bdc94e5a294860a386044be6f4b68669e418a57))
* **learn:** drop the phone padding override on course card buttons, guard missing selectors and rebuild reference CSS ([b7cc722](https://github.com/midhey/averra-cms/commit/b7cc7227db476ebb6fb6495088f4f94a7b58bf62))
* **learn:** give the reference the same header menu, footer and tab title as the cabinet ([ecd39a8](https://github.com/midhey/averra-cms/commit/ecd39a814300d099cadd8209010db5ae43495204))
* **learn:** keep focus after show more, lesson repeat, progress import and file restore choices ([ac06bcb](https://github.com/midhey/averra-cms/commit/ac06bcbda57143f4d89fca448a0d109f402f68ec))
* **learn:** keep lesson links, outline and highlights readable ([725c5e8](https://github.com/midhey/averra-cms/commit/725c5e86dfc2a74af34b0931446b6bf78e205756))
* **learn:** keep reference catalogue headings out of disclosure summaries ([11fb481](https://github.com/midhey/averra-cms/commit/11fb48158a345671fbc3fefbdfaeaf3ee0f1ebb5))
* **learn:** keep the draft revision after a lesson restore ([dbdbb1e](https://github.com/midhey/averra-cms/commit/dbdbb1ef86b245ec0fe0ac450d613316e6baec7e))
* **learn:** keep the home stamp off the answer and enlarge word audio buttons on touch ([44e1b76](https://github.com/midhey/averra-cms/commit/44e1b767de68b1c1d917116952bf0c67abb70955))
* **learn:** keep the next-lesson button coloured on hover ([214166a](https://github.com/midhey/averra-cms/commit/214166a80f4d5d9df2cd671aa44c0927bd15b0df))
* **learn:** make cabinet button labels bold through a theme token ([c18a122](https://github.com/midhey/averra-cms/commit/c18a122a1b4f3213679873aa0a3e8661c003f57a))
* **learn:** notify the owner when the provider cancels an automatic refund ([7c660d1](https://github.com/midhey/averra-cms/commit/7c660d1be281dc4fdccf387db429e14531eb4af2))
* **learn:** pick cabinet sticker and state colours by contrast ([fbd96d8](https://github.com/midhey/averra-cms/commit/fbd96d86acd016ae1078e54064da8802567228ac))
* **learn:** rate-limit student invitations per mailbox and per inviter ([b139dc2](https://github.com/midhey/averra-cms/commit/b139dc26cfcd520a757236e73d0e57450eb1fdef))
* **learn:** readable accent text, chip counters and level labels in every theme ([e55fa45](https://github.com/midhey/averra-cms/commit/e55fa45c1acb3846915f8e91a8b6aab870021e22))
* **learn:** readable cabinet in dark themes, state colours and hover fixes ([485bd01](https://github.com/midhey/averra-cms/commit/485bd017d4ae173827d795aeba3f2b6518e19605))
* **learn:** refund and notify the owner when a paid sale has no access ([f03cb77](https://github.com/midhey/averra-cms/commit/f03cb77f4411012fa9d6ca72c924b6615237e1cf))
* **learn:** respect closed lessons, bound student sync and refund sales without access ([13506ad](https://github.com/midhey/averra-cms/commit/13506ad3b977f17ae2b8acbab6d08316c376727f))
* **learn:** retry a failed cabinet sync after 20 seconds and let the e2e theme override skip theme.js ([088921b](https://github.com/midhey/averra-cms/commit/088921bdf6c324b13c7d8de94266a29b0c0a2440))
* **learn:** scope hotkeys, keep undo and announce results in the cabinet ([395001e](https://github.com/midhey/averra-cms/commit/395001ec3d6d0803f267187c3715edcf8daeee71))
* **learn:** size cabinet buttons with master Button sizes instead of page overrides ([9ebcb0c](https://github.com/midhey/averra-cms/commit/9ebcb0c1275e7a654c79e2f4de59814a1f65b36e))
* **learn:** stop checking YooKassa notifications for payments we never created ([6d17a43](https://github.com/midhey/averra-cms/commit/6d17a43d2a16cdaa5bdc270a8b2a2065df783949))
* **learn:** stop clipping focus rings on crumbs, chips and module tabs ([c256fbe](https://github.com/midhey/averra-cms/commit/c256fbed70e2abce91723f0c1743480482034a94))
* **learn:** take student consent only against a published privacy policy ([a914ddc](https://github.com/midhey/averra-cms/commit/a914ddcac22edca0468bd83c99c0c8f55a313bc3))
* **mail:** encrypt queued secrets, cap daily mail and fix notification gaps ([5fb3430](https://github.com/midhey/averra-cms/commit/5fb3430b45fd6d19e67f816374140009f3357b5a))
* **mail:** encrypt reset, invitation and login secrets while mail waits in the queue ([4b01f42](https://github.com/midhey/averra-cms/commit/4b01f42d3fe0b0d239ebf6bc8f7c0d7738bc8069))
* **mail:** keep attempts of queued mail when the SMTP server is down ([d93779e](https://github.com/midhey/averra-cms/commit/d93779ee4ea7172aea32d73fd74dde83d1ff2d6d))
* **mcp:** drop the leftover custom block save body and format the changed routes ([2155df2](https://github.com/midhey/averra-cms/commit/2155df291ad6f7c442d4201c4d8384d980c303a1))
* **notifications:** drop queued lead mail of unbound recipients and disabled owners ([13f6f3a](https://github.com/midhey/averra-cms/commit/13f6f3ac2c9ecf9114ee089d29b41b2a7540b576))
* **notifications:** reject Telegram link codes of disabled or demoted members ([62b82cb](https://github.com/midhey/averra-cms/commit/62b82cbcd6101543d5116449d5370642e41f67bf))
* **privacy:** close the 152-FZ gaps from the December audit ([d0ac42f](https://github.com/midhey/averra-cms/commit/d0ac42feddd9f1f9d445333c4fa68c059cbac185))
* **privacy:** close the gaps found in review ([d644e79](https://github.com/midhey/averra-cms/commit/d644e79b0770b2d8bf0a20465d312a9585a6942e))
* **publish:** keep publishes made while the API stops and build them after start ([36c1a30](https://github.com/midhey/averra-cms/commit/36c1a30b3808b3d4dac96fe1335a7d5f3d23c96f))
* reconcile the merged audit branches: generated vocabulary column, header fallback, MCP quote and formatting ([f3f4247](https://github.com/midhey/averra-cms/commit/f3f4247e498e92628f32ccc02e01a1ed08d8c72e))
* **security:** keep the site 404 page off the admin domain and add CSP to link preview ([cbd3380](https://github.com/midhey/averra-cms/commit/cbd3380e0c1d77291dcba5e27f7e2e5ef0eabe56))
* **security:** small site safety fixes from the December audit ([cbb1e62](https://github.com/midhey/averra-cms/commit/cbb1e62b20b903269dfe6799c1801d0f1ebdb3d6))
* **settings:** mention the footer callback form in legal page templates ([8e14922](https://github.com/midhey/averra-cms/commit/8e14922dff3d2835d5c9546e463d31ed2e282886))
* **sites:** drop hidden blocks from the public site snapshot ([6c455a1](https://github.com/midhey/averra-cms/commit/6c455a105f824e90454cbd2eef06b0da9d74244e))
* **sites:** keep published privacy and consent pages while forms link to them ([3735785](https://github.com/midhey/averra-cms/commit/3735785d000e9ce3d4d1a91acc4d79c6f53ae802))
* **test:** load the database template through the PGlite options object ([6059e82](https://github.com/midhey/averra-cms/commit/6059e825b9eac29a2cc6f154eaa59f92c2d2e0fc))


### Performance Improvements

* **admin:** stop refetching the media library on every tab focus ([8a83087](https://github.com/midhey/averra-cms/commit/8a83087b122ab272c44074f2c2bb02d6cc5a016f))
* **api:** answer cabinet data requests with 304 when nothing changed ([852bf9b](https://github.com/midhey/averra-cms/commit/852bf9be3501a2a756fe00791413b16c2c33f520))
* **api:** keep lesson captions and reference keys in generated columns ([a9c7906](https://github.com/midhey/averra-cms/commit/a9c79066624666d815a64362da1612e351209f1b))
* **api:** read only block ids of the main page for the cabinet theme ([1e920b5](https://github.com/midhey/averra-cms/commit/1e920b5d04571f99e936c917dea5973b80165132))
* **api:** read preview menu blocks of all pages in one query ([2bb6f60](https://github.com/midhey/averra-cms/commit/2bb6f606ef5d3287b3f1886707eb184ee0228f4f))
* **api:** revalidate cabinet logo, covers and badges with ETag ([6605461](https://github.com/midhey/averra-cms/commit/6605461614700ff0c2c1b7b9652435118e42cad2))
* **learn:** load a linked lesson together with the course outline ([1c4ee02](https://github.com/midhey/averra-cms/commit/1c4ee02deadf58f9671b272c32a8cae688371749))
* **learn:** stop refetching the student snapshot after every answer and poll less ([c12c645](https://github.com/midhey/averra-cms/commit/c12c645acae70ddbf518e25b8808b868cafce0de))
* **schema:** build block JSON schemas lazily and let bundlers drop unused schemas ([92eef9c](https://github.com/midhey/averra-cms/commit/92eef9cb5d3a48c5767613f86196667f792e9af9))
* **tokens:** load Manrope and Caveat as variable fonts ([a42a0f0](https://github.com/midhey/averra-cms/commit/a42a0f00d2e622bbf1f4d7a5382ae16d696e487b))
* **tokens:** load Manrope and Caveat as variable fonts ([d1bc202](https://github.com/midhey/averra-cms/commit/d1bc20240f36ba048d4e231658134cd58aa06b48))

## [0.16.1](https://github.com/midhey/averra-cms/compare/v0.16.0...v0.16.1) (2026-12-15)


### Bug Fixes

* **learn:** keep link-styled buttons readable on hover ([248ee7b](https://github.com/midhey/averra-cms/commit/248ee7b331b359156920844c6ea40169e6723d16))
* **learn:** keep link-styled buttons readable on hover ([5ccc1fb](https://github.com/midhey/averra-cms/commit/5ccc1fb6a7f55a748416c386b7d64465cdffdd52))

## [0.16.0](https://github.com/midhey/averra-cms/compare/v0.15.0...v0.16.0) (2026-12-15)


### Features

* **learn:** soft paper shadows and paper secondary buttons in the cabinet ([#27](https://github.com/midhey/averra-cms/issues/27)) ([99aef5d](https://github.com/midhey/averra-cms/commit/99aef5ddf0da983b8af6c12765f90f27e9385a10))


### Bug Fixes

* **admin:** keep input typed while a draft is being saved ([5f88a5d](https://github.com/midhey/averra-cms/commit/5f88a5d3d4e1b14cc0dea34fcf61318d55fd1bf9)), closes [#22](https://github.com/midhey/averra-cms/issues/22)
* **admin:** show required groups and links without a value in schema forms ([4b2a088](https://github.com/midhey/averra-cms/commit/4b2a088947e93536399d114f03b0c392eee7fd98)), closes [#25](https://github.com/midhey/averra-cms/issues/25)
* **api:** build an imported template in the running API queue ([078fe54](https://github.com/midhey/averra-cms/commit/078fe5449181dbf9e11dc6453d9aa65ce73f36ad))
* **blocks:** send window forms whose fields are named like form properties ([19df6df](https://github.com/midhey/averra-cms/commit/19df6df822623d590aff380069c146c8f5d052b3)), closes [#25](https://github.com/midhey/averra-cms/issues/25)
* check draft versions on save and publish, keep input typed during saves ([2aef2f4](https://github.com/midhey/averra-cms/commit/2aef2f4c8cc3bfff6734c882ac8e6d0c08b55341))
* close small 500s and form, cookie and schema form bugs ([5321876](https://github.com/midhey/averra-cms/commit/5321876c7b5866671d8141a67719271e4f003c9e))
* **cookies:** apply a consent change to other open tabs ([9b8a4a6](https://github.com/midhey/averra-cms/commit/9b8a4a6f73f27c8978f1888eadff2ec88b6580bb)), closes [#25](https://github.com/midhey/averra-cms/issues/25)
* **custom-blocks:** report a malformed mediaId in the example as a field error ([22f5ed9](https://github.com/midhey/averra-cms/commit/22f5ed9fe978a0f3847dfca6e5a95ce5f181f4ad)), closes [#25](https://github.com/midhey/averra-cms/issues/25)
* **deploy:** close restore rollback gaps and pass the build memory limit ([6f1e12f](https://github.com/midhey/averra-cms/commit/6f1e12f9dc756b5793b9e804de76c07782f0a3cc))
* **deploy:** close rollback gaps in restore and restore-dump ([539e78f](https://github.com/midhey/averra-cms/commit/539e78f48da8860e706210b7e3482e5b0712494c))
* **deploy:** drop the previous media on restore-dump --dismiss after a finished swap ([106520e](https://github.com/midhey/averra-cms/commit/106520e861756e084470ee7073cd77e43e1e5bdc))
* **deploy:** keep restore-dump media rollback safe on retry and mid-swap ([b867e85](https://github.com/midhey/averra-cms/commit/b867e85a21fe4180a706eb52aff321d617a96a36))
* **deploy:** pass PUBLISH_MAX_MEMORY_MB to the API container ([5c9ae47](https://github.com/midhey/averra-cms/commit/5c9ae479c281890ea33a60721b9d99f43c274fec))
* **export:** keep tel: and mailto: header links valid in site templates ([8eb23df](https://github.com/midhey/averra-cms/commit/8eb23df21094dcb54b397b72151588fb013d16bd)), closes [#25](https://github.com/midhey/averra-cms/issues/25)
* **learn:** check the lesson draft revision on save and publish ([fa117a5](https://github.com/midhey/averra-cms/commit/fa117a51a16df5cd901cd4b4f2fe2c77d013a896)), closes [#22](https://github.com/midhey/averra-cms/issues/22)
* **learn:** keep lesson answers when a background reload fails ([7c38593](https://github.com/midhey/averra-cms/commit/7c38593b59fc19f5b0da2ac38ca6415c4fb8c172)), closes [#22](https://github.com/midhey/averra-cms/issues/22)
* **learn:** keep the owner's lesson access draft when an editor publishes ([28d1719](https://github.com/midhey/averra-cms/commit/28d1719ccb61cabebf800ddeadf309874ab04288)), closes [#23](https://github.com/midhey/averra-cms/issues/23)
* **learn:** recover stuck and stale course payments ([4a2a177](https://github.com/midhey/averra-cms/commit/4a2a177843d4e00dcd07b36070fdddb776a9c4f0)), closes [#23](https://github.com/midhey/averra-cms/issues/23)
* **learn:** recover stuck and stale course payments and close sync and access gaps ([81b5963](https://github.com/midhey/averra-cms/commit/81b59633d8e98e7a425aac0a04b08935d52da72d))
* **learn:** reserve the refund for a closed sale with the payment ([297b6d9](https://github.com/midhey/averra-cms/commit/297b6d9caefcc2cb0a5b2729878f3f2e11e91f4d))
* **learn:** split progress sync batches by request size ([27cda7b](https://github.com/midhey/averra-cms/commit/27cda7b862516163b8f84f23b7acd4fbd8dcf550)), closes [#23](https://github.com/midhey/averra-cms/issues/23)
* **pages:** check the draft version on save and publish ([e0edf85](https://github.com/midhey/averra-cms/commit/e0edf850834a97bdc0d21398858a0b5586cd8677)), closes [#22](https://github.com/midhey/averra-cms/issues/22)
* **seo:** keep redirect rows with extra keys and match decoded backslash paths ([089a491](https://github.com/midhey/averra-cms/commit/089a491c8a1f42809a7bf24c808f1929cb3be535))
* **seo:** keep redirects with percent-encoded paths after saving ([d2edd0e](https://github.com/midhey/averra-cms/commit/d2edd0e7bad2fca39914b79e34aad5cb5418b239))
* **seo:** keep redirects with percent-encoded paths after saving ([cf94747](https://github.com/midhey/averra-cms/commit/cf94747c29ca7047459b88cd9df9aa4b2e2e95f3)), closes [#21](https://github.com/midhey/averra-cms/issues/21)

## [0.15.0](https://github.com/midhey/averra-cms/compare/v0.14.2...v0.15.0) (2026-12-10)


### Features

* **learn:** add course categories, a cabinet tutor and the home sample fields ([d3a9e4b](https://github.com/midhey/averra-cms/commit/d3a9e4b6ee521ecaf534ec0ae9d55eae69a86ebc))
* **learn:** cabinet logo as an image ([10d5c9f](https://github.com/midhey/averra-cms/commit/10d5c9f0d18686012130166ef36de4ee81099299))
* **learn:** match placement questions and results to the mockups ([b794285](https://github.com/midhey/averra-cms/commit/b7942854250cb676be751ad11cfc015ad4782f4a))
* **learn:** match the cabinet home to the mockups pixel by pixel ([f3ee45d](https://github.com/midhey/averra-cms/commit/f3ee45d3f5b787d13e8d379c898325d56426f656))
* **learn:** match the course catalogue to the mockups ([9d6f139](https://github.com/midhey/averra-cms/commit/9d6f13967c19450ea0d916e66f5cb9b4e7d2953d))
* **learn:** match the lesson frame to the mockups ([bf51c42](https://github.com/midhey/averra-cms/commit/bf51c42c068762916d246abf37d419268d804d4b))
* **learn:** match the lesson summary to the mockups ([68a9ac5](https://github.com/midhey/averra-cms/commit/68a9ac5b11c25d036cfa6bac02260cedeac32d07))
* **learn:** match the placement intro to the mockups ([ed99f3b](https://github.com/midhey/averra-cms/commit/ed99f3bda33c83c49903fd7e3a9c82a29f45a601))
* **learn:** match the progress page to the mockups ([0e33d7d](https://github.com/midhey/averra-cms/commit/0e33d7d272461f6ee41965323b9804fd9e66ffa9))
* **learn:** match the reference index and articles to the mockups ([4b39288](https://github.com/midhey/averra-cms/commit/4b39288179e73acdf53d1532c23e7e5d12eb7387))
* **learn:** match the vocabulary page to the mockups ([d94802e](https://github.com/midhey/averra-cms/commit/d94802e34b99f38472068813a2a0cb2589041454))
* **learn:** match vocabulary review to the mockups ([271dc2d](https://github.com/midhey/averra-cms/commit/271dc2d410da912e86f20d0811033d9e197308de))
* **learn:** show one lesson part per screen as on the mockups ([b1c79f3](https://github.com/midhey/averra-cms/commit/b1c79f376f8a33000bf2579d1aea6dba0b5a0882))
* **theme:** explicit sticker and level palette ([291d927](https://github.com/midhey/averra-cms/commit/291d927e42f7ea82613d1046df6dbaae90220158))
* **ui:** show a styled select list on desktop and keep the native one on phones ([6364917](https://github.com/midhey/averra-cms/commit/63649171c8ff3d656057e4f49d273c68ca2591b4))


### Bug Fixes

* **learn:** keep the placement link named on phones and update e2e for the new layouts ([30b73ad](https://github.com/midhey/averra-cms/commit/30b73ad3bf21806ac96779dd783b4ed6de20867f))
* **learn:** load the font weights the cabinet mockups use ([fae639f](https://github.com/midhey/averra-cms/commit/fae639f4e8c1d349a53f1ec4ad4b06b2ed5ca43f))
* **learn:** match lessons to the mockups ([238795b](https://github.com/midhey/averra-cms/commit/238795b127d48ab64ac24f6391ef486ae6c20330))
* **learn:** match progress, vocabulary and placement to the mockups ([0230db2](https://github.com/midhey/averra-cms/commit/0230db22eda9f8d51605e7b6fcbb01205eef00b5))
* **learn:** match the cabinet home and course catalog to the mockups ([c133c2e](https://github.com/midhey/averra-cms/commit/c133c2ecb4b884c628e905bce19447ac8c5bb227))
* **learn:** match the phone menu to the mockup and declare the part level colour ([048112f](https://github.com/midhey/averra-cms/commit/048112f639fa0281dafff5f4e4b69da55ea259bd))

## [0.14.2](https://github.com/midhey/averra-cms/compare/v0.14.1...v0.14.2) (2026-12-09)


### Bug Fixes

* **learn:** keep the lesson step chosen in the outline when the page shrinks ([0e5394f](https://github.com/midhey/averra-cms/commit/0e5394f39d8d64982567459c75404549124371df))

## [0.14.1](https://github.com/midhey/averra-cms/compare/v0.14.0...v0.14.1) (2026-12-08)


### Bug Fixes

* **blocks:** size header reserves for the widest system font ([790b277](https://github.com/midhey/averra-cms/commit/790b277beaff2459bc4dcbdcd17eb8b204820586))

## [0.14.0](https://github.com/midhey/averra-cms/compare/v0.13.0...v0.14.0) (2026-12-08)


### Features

* **learn:** cabinet shell with a burger menu and text logo ([ed0d44c](https://github.com/midhey/averra-cms/commit/ed0d44c29662ad023394cb11802b9ca9040a37f6))
* **learn:** course catalog with my courses and filters ([e97e54b](https://github.com/midhey/averra-cms/commit/e97e54b13a0b132e094d037dd215f6dd59fa6d05))
* **learn:** course cover images ([c541bda](https://github.com/midhey/averra-cms/commit/c541bda48deaef7119f1ac3ade80d017c0204281))
* **learn:** lesson steps, checks and summary in the notebook style ([f53ce0d](https://github.com/midhey/averra-cms/commit/f53ce0d898243f40b4cbf66173fbdaaabac4da93))
* **learn:** new cabinet home ([ce75f6f](https://github.com/midhey/averra-cms/commit/ce75f6f2d0e6d8c8032ee8cb786982e307df112a))
* **learn:** placement test intro, questions and result redesign ([66d9113](https://github.com/midhey/averra-cms/commit/66d91133de7b6b50abf4063ba1ffeffd1f64eec7))
* **learn:** progress page with weekly chart and stamps ([20b0e70](https://github.com/midhey/averra-cms/commit/20b0e70b96cbdf8cc3c95ea9175003f2908dc3d9))
* **learn:** reference article with collapsible columns and reading progress ([74ac974](https://github.com/midhey/averra-cms/commit/74ac9748c5fcd9f0cfdb8eb3ddd1eae0189e6b4a))
* **learn:** reference index as a card catalog ([cc39eec](https://github.com/midhey/averra-cms/commit/cc39eec625b8e76dd245e3dfe6df720e4e1df6bc))
* **learn:** vocabulary sheet and review with interval hints ([8b42482](https://github.com/midhey/averra-cms/commit/8b4248295dbae43fce6d8ecd44caed83d2114a9f))
* **ui:** add master components for buttons, links, chips, breadcrumbs and disclosure ([7288604](https://github.com/midhey/averra-cms/commit/7288604205c997c886a7081372c99b9bd710e60a))
* **ui:** add notebook components and the burger menu ([643cb0d](https://github.com/midhey/averra-cms/commit/643cb0d1990cd54d856d8e5c5c65c0247fbd0a05))


### Bug Fixes

* **admin:** keep short wrapping segment options in one row ([f60878c](https://github.com/midhey/averra-cms/commit/f60878c8033ad4495b1715c8e07d1d20c7da9454))
* **learn:** align course covers in my courses ([388ce48](https://github.com/midhey/averra-cms/commit/388ce48f58b1350e7db5cad85e9f589688391f6c))
* **learn:** keep reference index cards at card width ([09cf055](https://github.com/midhey/averra-cms/commit/09cf0554a17a6eb1eee3144542456bf94c69e129))
* **learn:** vocabulary listen buttons use the cabinet master button ([514635a](https://github.com/midhey/averra-cms/commit/514635af15987d2ed31fe817c90a489078843d3d))

## [0.13.0](https://github.com/midhey/averra-cms/compare/v0.12.0...v0.13.0) (2026-12-07)


### Features

* **learn:** add the voice connector for a home computer ([75c62db](https://github.com/midhey/averra-cms/commit/75c62db24e31ecb60565b37e3f14c6e80ecbb666))
* **learn:** show courses, a level road and tools on the cabinet home ([8f7f221](https://github.com/midhey/averra-cms/commit/8f7f22108981488aa3f88cf85a4cae630e125d15))
* **learn:** voice lessons with recorded audio from a paired computer ([efbb533](https://github.com/midhey/averra-cms/commit/efbb53348a630106e14e31c9bfa62865450e4cc9))


### Bug Fixes

* **admin:** add search markup settings ([8dc7bf9](https://github.com/midhey/averra-cms/commit/8dc7bf9089fceb5a75c7ea24372ad10b54ac74a2))
* **admin:** calm disabled buttons and hide actions that cannot run ([c513bd1](https://github.com/midhey/averra-cms/commit/c513bd14fbcf49e49aa7ffad8e802ae47d2ae93d))
* **admin:** drop the dashed border from the read-only theme palette ([46601a9](https://github.com/midhey/averra-cms/commit/46601a9288c0dc14996634964967fc57ca5474f6))
* **admin:** link the learning cabinet from the site menu ([4989a06](https://github.com/midhey/averra-cms/commit/4989a062b16a00d393202dc61904dbd9e4bcef8a))
* **admin:** one width rule for screens and a full-width toggle ([6c0b065](https://github.com/midhey/averra-cms/commit/6c0b065cbb95c1affe4c8d9343e023eb2457206d))
* **admin:** tidy the students screen ([75fd352](https://github.com/midhey/averra-cms/commit/75fd3521930e3f215e1c48944e84995203b50489))
* **blocks:** center the text column on document pages ([0a898ea](https://github.com/midhey/averra-cms/commit/0a898ea1f2f362d45d635a600ab7525dff1f63f8))
* **learn:** import only the reference into an existing course ([5d8fc12](https://github.com/midhey/averra-cms/commit/5d8fc128fc83b76873fa2ffc878c60e2511d7ae1))
* **learn:** keep the cabinet home inside the page grid ([35276d3](https://github.com/midhey/averra-cms/commit/35276d30965b03d8f59629e3cf1d78ffdaf9fa22))
* **learn:** let owners add achievements and use their own icons ([d8d0919](https://github.com/midhey/averra-cms/commit/d8d09199d9748d06902f19e7bb78489aef696e34))
* **renderer:** mark up the site name and breadcrumbs for search engines ([e1850d7](https://github.com/midhey/averra-cms/commit/e1850d79a73b6591de78cf06e0dae44a10120b73))

## [0.12.0](https://github.com/midhey/averra-cms/compare/v0.11.0...v0.12.0) (2026-12-04)


### Features

* **learn:** add the cabinet home page with a live example and contents ([ef4dde6](https://github.com/midhey/averra-cms/commit/ef4dde659f3dd05c2dfd53ca6252a526993daf4a))
* **learn:** bring back the course reference with public article pages ([586ac8e](https://github.com/midhey/averra-cms/commit/586ac8e7a74faa500f0cb528dc5a4ae54c74595b))

## [0.11.0](https://github.com/midhey/averra-cms/compare/v0.10.0...v0.11.0) (2026-12-03)


### Features

* **learn:** make achievement icons configurable ([e6367d7](https://github.com/midhey/averra-cms/commit/e6367d7b514884e8695447ae6e51a097f7448079))
* **learn:** redesign lesson and course outline screens ([c3c97f1](https://github.com/midhey/averra-cms/commit/c3c97f183b4a65bed2a66543837fa2966a7e94b9))
* **learn:** redesign progress and vocabulary pages, let students delete words ([48993d1](https://github.com/midhey/averra-cms/commit/48993d1d18b9d9887d53936c64d7e6e974deb392))
* **learn:** redesign the placement test screens ([f110285](https://github.com/midhey/averra-cms/commit/f11028579eb5f00bc17cdde2fcc4c6d2550601e1))
* **learn:** redesign the student course catalog ([2270b17](https://github.com/midhey/averra-cms/commit/2270b17af8ff0cfd778541c358f4099f449e0513))
* **learn:** sticky cabinet header from site settings and footer with contact icons ([27641c1](https://github.com/midhey/averra-cms/commit/27641c1d54dd25afe4be92340fd40816035f58ed))


### Bug Fixes

* **learn:** bring back links to neighbouring lessons ([91196e7](https://github.com/midhey/averra-cms/commit/91196e7a39a5e450447ae19b23babfb7910a5c85))
* **learn:** keep achievement icons in site export and template ([b2c26a3](https://github.com/midhey/averra-cms/commit/b2c26a321da7329e6bd1d0c6d98b6a0bc18bcd18))
* **learn:** keep keyboard focus after deleting a vocabulary word ([1217824](https://github.com/midhey/averra-cms/commit/1217824f3407c1e1c59d5a79a92958dcd01b1b6e))

## [0.10.0](https://github.com/midhey/averra-cms/compare/v0.9.0...v0.10.0) (2026-12-02)


### Features

* **admin:** add site-branded appearance ([539aceb](https://github.com/midhey/averra-cms/commit/539aceb763b54777f1c0fde96b5533c33149fda1))
* **admin:** filter media and improve mobile site settings ([3421e8e](https://github.com/midhey/averra-cms/commit/3421e8ec208d0b3450bf80c870309443b687954c))
* **admin:** improve course navigation and placement bank editing ([c007e2c](https://github.com/midhey/averra-cms/commit/c007e2c547b584e5178083fa49edc891df840d34))
* **admin:** keep side panels in view while scrolling ([1e5ad94](https://github.com/midhey/averra-cms/commit/1e5ad945cd248f907c1f9c9f7776016efdc37841))
* **admin:** show student progress by course ([f9bfef6](https://github.com/midhey/averra-cms/commit/f9bfef65850323aed755dc4f6f6ea30248d1736b))
* **admin:** widen workspaces and expand text editing ([c87f6d3](https://github.com/midhey/averra-cms/commit/c87f6d3bb0711d8153d1103225abe869829a5417))
* **deploy:** remove images of old versions after an update ([c7afe94](https://github.com/midhey/averra-cms/commit/c7afe946ed6437920708ab364fc97c3399bfd4ea))
* **learn:** add two-step student registration ([93a8ee0](https://github.com/midhey/averra-cms/commit/93a8ee02b9f266d94e73e8aa318c44295a516834))
* **learn:** expose published vocabulary availability ([0cf771f](https://github.com/midhey/averra-cms/commit/0cf771f289b16266210e663feb4b45755901c585))


### Bug Fixes

* **admin:** clarify custom block placement and show script diagnostics ([4220fa9](https://github.com/midhey/averra-cms/commit/4220fa9a2421ecfbf3f8e8db706f4145da8c0909))
* **admin:** let the site script be published under the admin CSP ([74060ea](https://github.com/midhey/averra-cms/commit/74060eaf508ab065fc61b35f8276d2eac8bc6666))
* **admin:** name expand buttons after their fields ([88a4d98](https://github.com/midhey/averra-cms/commit/88a4d9874c0ee24dc17e15aaf37ca52ccce11985))
* **admin:** show the Averra mark as the admin favicon ([5b1aa09](https://github.com/midhey/averra-cms/commit/5b1aa09c30ec8d44ef5b4dbae54fcffb9191bc18))
* **admin:** simplify payment and mail settings ([b733ae7](https://github.com/midhey/averra-cms/commit/b733ae73db24c7d2b503a2327dae2400640cd154))
* **admin:** surface code diagnostics and clarify empty states ([40841e5](https://github.com/midhey/averra-cms/commit/40841e598ac0bbeb513198bf5a371ef679b3e3ae))
* **learn:** contain lesson outlines and disable empty publication ([69e142f](https://github.com/midhey/averra-cms/commit/69e142fe8cfec38f20ed08dedd093e85d3dd5b2c))
* **learn:** identify test checkout and exclude test sales from totals ([79a83cd](https://github.com/midhey/averra-cms/commit/79a83cd7db60833e2791b21f05e4c92659c3843f))
* **learn:** improve student cabinet screens across course types ([1c298fa](https://github.com/midhey/averra-cms/commit/1c298fafdd6e7c6bb7756920dea4f305cf2a5d17))
* **learn:** render the cabinet in the published site theme ([6ff8441](https://github.com/midhey/averra-cms/commit/6ff8441506a5ee91a5c758dd1a66a2951d1b290e))
* **learn:** standardize lesson and vocabulary field focus ([23951be](https://github.com/midhey/averra-cms/commit/23951be87a772049d7518fcc4916f9d9d91f3200))
* **learn:** use a floating label for the email code field ([24450dc](https://github.com/midhey/averra-cms/commit/24450dcbff3b28db1c372d98ee3c3c6e665498c1))
* **tokens:** require opt-in for additional draft rights ([4385ad3](https://github.com/midhey/averra-cms/commit/4385ad3e393f4c1f9a898fc21bee6e168b6ae30c))

## [0.9.0](https://github.com/midhey/averra-cms/compare/v0.8.1...v0.9.0) (2026-11-30)


### Features

* **admin:** add the learning overview with sales, funnel and drop-off ([687f709](https://github.com/midhey/averra-cms/commit/687f709b8fc2f63d59053040dc71b4dd621bc74d))
* **admin:** edit lessons in three panes with a live preview ([f5fb093](https://github.com/midhey/averra-cms/commit/f5fb0930f700ac99759ffc5ef882f3d0df62bdf6))
* **admin:** rework students with a detail card and inline access ([f7e19dc](https://github.com/midhey/averra-cms/commit/f7e19dcc0846360b52cde1cc38ac576c953c04b5))
* **admin:** rework the course outline with inline access and bulk actions ([a65547e](https://github.com/midhey/averra-cms/commit/a65547e018353a9b39d98bfb0b6e88263c2107bb))
* **learn:** redesign the student app around the site theme ([ffb0c47](https://github.com/midhey/averra-cms/commit/ffb0c473c9a9b9cd1abaaf188128e53476bf8f63))
* **learn:** sell course access through YooKassa ([134a0ad](https://github.com/midhey/averra-cms/commit/134a0ad3994ab0febdfe527e76a68a329745dbd7))
* **learn:** split the placement test into parts by skill ([6074285](https://github.com/midhey/averra-cms/commit/607428588d65d25ca9b41cdb7a22e26a2239ab5c))
* **mcp:** read and edit the placement test draft ([855f9e2](https://github.com/midhey/averra-cms/commit/855f9e200260a6878a9d03dad56d823ee8b4b300))


### Bug Fixes

* **learn:** tidy sale dates and student emails in sales ([4f0607f](https://github.com/midhey/averra-cms/commit/4f0607f9917cf47447c0240c5e58b3588f4b16b5))

## [0.8.1](https://github.com/midhey/averra-cms/compare/v0.8.0...v0.8.1) (2026-11-30)


### Bug Fixes

* **api:** stop external database connections from hanging forever ([bd0aef7](https://github.com/midhey/averra-cms/commit/bd0aef7e2ffbba919f918d4dc9d1cc61d2a65391))

## [0.8.0](https://github.com/midhey/averra-cms/compare/v0.7.0...v0.8.0) (2026-11-29)


### Features

* **learn:** add courses, EnglishBook import and lesson player ([6f13003](https://github.com/midhey/averra-cms/commit/6f1300340397db2fe0a6d6a1d6ae15930b9e02cc))
* **learn:** add the student app on the learn domain ([0128490](https://github.com/midhey/averra-cms/commit/01284909a06648cb6548e6d5022d3439f1bc0405))
* **learn:** edit and publish courses in the admin ([4ae4913](https://github.com/midhey/averra-cms/commit/4ae4913a3db62c985d8133fdc3e207474d2c298e))
* **learn:** manage students and grant access to locked lessons ([920f0dc](https://github.com/midhey/averra-cms/commit/920f0dc6a9a7edd9a4016f9912116dbde192e1c9))
* **learn:** show the course programme on the site and lead visitors into the app ([4d9434a](https://github.com/midhey/averra-cms/commit/4d9434a6dc1b1e68283db509c1556237edcc4783))
* **learn:** sign students in with an email code and sync progress ([c577ce1](https://github.com/midhey/averra-cms/commit/c577ce14b00be9e1670d4c254f90251a40501218))
* **mcp:** draft course lessons through MCP ([279897c](https://github.com/midhey/averra-cms/commit/279897cec374540afff8c7ce7c31224ab0c15b79))


### Bug Fixes

* **admin:** await lazy routes before rendering ([722a301](https://github.com/midhey/averra-cms/commit/722a30181f366dad9d681368ab03f2a5d419c67e))
* **admin:** declare site theme variables used by learn styles ([6c61f44](https://github.com/midhey/averra-cms/commit/6c61f4486c938476309721bf49ee82a915bf2e25))

## [0.7.0](https://github.com/midhey/averra-cms/compare/v0.6.0...v0.7.0) (2026-11-29)


### Features

* **admin:** add a publish rail to the page editor ([7827a0e](https://github.com/midhey/averra-cms/commit/7827a0e5f05ef95e1066ead9856726f758c41640))
* **deploy:** send a strict CSP with the admin page ([b9e3cd5](https://github.com/midhey/averra-cms/commit/b9e3cd5b6bfdbe61c3c48bc8577adf1576ff6234))

## [0.6.0](https://github.com/midhey/averra-cms/compare/v0.5.0...v0.6.0) (2026-11-28)


### Features

* **admin:** group the menu, rework the setup checklist and split SEO ([182db39](https://github.com/midhey/averra-cms/commit/182db39b1bf0118fc4ad67df7311b0456e229dd5))


### Bug Fixes

* **admin:** dialog focus, empty search and missing images ([be2e435](https://github.com/midhey/averra-cms/commit/be2e435de9bf52fc03a964f104d5aa55866a0291))
* **api:** limit body size and rate of public JSON routes ([1e7f67c](https://github.com/midhey/averra-cms/commit/1e7f67c628d5bf70f6c5e6d09d5e776c5836a821))
* **deploy:** answer the readiness check only inside the server ([5fb1929](https://github.com/midhey/averra-cms/commit/5fb1929af36b933faca24634e28de67a5356baac))
* **deploy:** pick the build memory limit from the server RAM ([4ea39b7](https://github.com/midhey/averra-cms/commit/4ea39b7e5db857730a7799ebff465da79488d1d7))


### Performance Improvements

* **admin:** load screens on demand ([5f9fb14](https://github.com/midhey/averra-cms/commit/5f9fb14344408411034cbd54d5374faae402c34b))

## [0.5.0](https://github.com/midhey/averra-cms/compare/v0.4.1...v0.5.0) (2026-11-17)


### Features

* **mcp:** add ready-made prompts for common site tasks ([084ae2d](https://github.com/midhey/averra-cms/commit/084ae2dc674f1398d7c46e90268141193d552fa1))
* **preview:** share a time-limited link to the site drafts ([7e95650](https://github.com/midhey/averra-cms/commit/7e95650e1f5d4da195fe7d24a45c68aa0a7aebf3))
* **templates:** start a new client site from a site template ([c0458e2](https://github.com/midhey/averra-cms/commit/c0458e2272d7753ec59746987d62b724c1d0253f))

## [0.4.1](https://github.com/midhey/averra-cms/compare/v0.4.0...v0.4.1) (2026-11-17)


### Bug Fixes

* **deploy:** never overwrite a safety dump created in the same second ([ef00bc0](https://github.com/midhey/averra-cms/commit/ef00bc0b3af5499e305e831f5ff7665f1937e16c))

## [0.4.0](https://github.com/midhey/averra-cms/compare/v0.3.0...v0.4.0) (2026-11-17)


### Features

* **admin:** add switch variants and themed controls showcase ([a2a988a](https://github.com/midhey/averra-cms/commit/a2a988a9e02c31cd3c69431b1f117df294a1145c))
* **admin:** dark theme ([c5dc506](https://github.com/midhey/averra-cms/commit/c5dc506f071da5e74445ea486345cb177499ff93))
* **editor:** hide a block on the site without deleting it ([1e623cc](https://github.com/midhey/averra-cms/commit/1e623cc7ee5eb42d8feba1e41cf843520e530b28))
* **history:** add revision history for site-wide settings ([70b443f](https://github.com/midhey/averra-cms/commit/70b443f08147f13600e74bcc3aad7c25e4d9e7c5))
* **leads:** record where a lead came from and show a source summary ([b54ee0e](https://github.com/midhey/averra-cms/commit/b54ee0e1a08581fcdc3e3d47f9e6e8b46bfe171d))
* **mcp:** add page listing and image uploads ([0413d1f](https://github.com/midhey/averra-cms/commit/0413d1f16c7c431ac42d586bfa4a393a5fe2b143))
* **mcp:** let tokens save theme, header and footer drafts ([d681ca9](https://github.com/midhey/averra-cms/commit/d681ca9c9abbe65ec9749714231eaa8c1a4cce78))
* **notifications:** alert when the site is down or a certificate expires ([a0c7222](https://github.com/midhey/averra-cms/commit/a0c7222fa49e6ec5a640598349a3a0c970d99f7c))


### Bug Fixes

* **header:** only the owner publishes a changed header or footer look ([9fdbd87](https://github.com/midhey/averra-cms/commit/9fdbd8772891ba8bceb107c159ff2b059cc542a5))

## [0.3.0](https://github.com/midhey/averra-cms/compare/v0.2.1...v0.3.0) (2026-11-16)


### Features

* **mail:** style site letters with the site theme ([ce44a3d](https://github.com/midhey/averra-cms/commit/ce44a3d9bbdee9b21abbb63cdf0915ad668d73df))

## [0.2.1](https://github.com/midhey/averra-cms/compare/v0.2.0...v0.2.1) (2026-11-16)


### Bug Fixes

* **deploy:** keep the admin domain out of search results ([eccb611](https://github.com/midhey/averra-cms/commit/eccb6112db086372a8d64669653c5b28a91de05d))

## [0.2.0](https://github.com/midhey/averra-cms/compare/v0.1.1...v0.2.0) (2026-11-13)


### Features

* **mail:** edit mail templates in the admin and via MCP drafts ([ca58ef0](https://github.com/midhey/averra-cms/commit/ca58ef043f232ad4cee189191be870d21b64ee38))
* **status:** check for new versions from the admin on demand ([988ae73](https://github.com/midhey/averra-cms/commit/988ae737a0fc5df47a59dee3da5bb66ff4cf93ad))

## [0.1.1](https://github.com/midhey/averra-cms/compare/v0.1.0...v0.1.1) (2026-11-13)


### Bug Fixes

* **publish:** resolve renderer packages from the build cache in the image ([0e8a95a](https://github.com/midhey/averra-cms/commit/0e8a95a1733d2b0272abf972f7fa8f8bb2af8d07))

## 0.1.0 (2026-11-13)


### Features

* add a theme editor with presets, contrast checks and self-hosted fonts ([2cf1da5](https://github.com/midhey/averra-cms/commit/2cf1da51e1258790a074f95a95f859c5701f6750))
* add cookie notice and privacy policy settings with consent-gated scripts ([c65dc84](https://github.com/midhey/averra-cms/commit/c65dc8416fde584a3835bd68ae7c5e76af301d5f))
* add gallery, team, reviews, clients and contacts blocks with SVG images ([d11554c](https://github.com/midhey/averra-cms/commit/d11554c5193cede259b892601bd0b23de369dd14))
* add notifications module with email and Telegram delivery for leads ([dcb67b3](https://github.com/midhey/averra-cms/commit/dcb67b38ba5e5789011fff083b89e7a05bf91749))
* add page SEO panel with checks, social card preview and generated OG images ([40cdf62](https://github.com/midhey/averra-cms/commit/40cdf623a8320cda22572e0172c95d0b1d15299b))
* add sanitized SVG logos and a video block ([29008f0](https://github.com/midhey/averra-cms/commit/29008f0899059bf15cf9e3fffdefb1ae82cf5dbd))
* add site footer with editor, publishing and renderer support ([d5bfb54](https://github.com/midhey/averra-cms/commit/d5bfb54e39aad06588b01a4104eb219437fe21fb))
* add site header with menu editor, publishing and renderer support ([abcd3f2](https://github.com/midhey/averra-cms/commit/abcd3f2d8d3d7fa14871c5b882679c17c474067e))
* add site-wide SEO settings, sitemap, robots, redirects and 404 page ([0b8dd1d](https://github.com/midhey/averra-cms/commit/0b8dd1d2bd12e946d51283adb5b04e0d96e5c85e))
* add text-image, stats, steps, pricing and FAQ blocks with FAQPage markup ([7d53aa4](https://github.com/midhey/averra-cms/commit/7d53aa4350283a89ee264e4c4661b6788969d10b))
* **admin:** add a block catalog with categories and sketches ([915cb11](https://github.com/midhey/averra-cms/commit/915cb11d9c2cdf8fafd9993ed58fd85dac32cf2a))
* **admin:** add a media library and image picker to the editor ([dcb9992](https://github.com/midhey/averra-cms/commit/dcb9992485287692b1484ff3cb1b082a5cc9b9e1))
* **admin:** add a page editor with schema-driven forms and live preview ([2dd3691](https://github.com/midhey/averra-cms/commit/2dd3691a66f31d2bda7e934993d140e32de62af2))
* **admin:** add a sign-in screen and role-aware UI ([73a0f35](https://github.com/midhey/averra-cms/commit/73a0f3555cf19d59e57e97023728594828910459))
* **admin:** add a version history panel to the editor ([7d25561](https://github.com/midhey/averra-cms/commit/7d255618505d4ba9668a04ea52542830b15ddc7c))
* **admin:** add drag and drop for blocks and list items ([ea6ca51](https://github.com/midhey/averra-cms/commit/ea6ca51a5f1189af4fc454972547e998b974fd0f))
* **admin:** add forgot/reset password and invitation screens ([4ae1510](https://github.com/midhey/averra-cms/commit/4ae15106378b3b469ec16df50e32bcd4fda5b0c6))
* **admin:** add header and footer settings screens ([db8b590](https://github.com/midhey/averra-cms/commit/db8b5905518126c500f0b6de89541a4ba4c99c55))
* **admin:** add leads list, lead details and form settings ([9719cd8](https://github.com/midhey/averra-cms/commit/9719cd82723458d44042c1a2c7972cdfa103f0b7))
* **admin:** add mail status screen and test mail sending ([a963356](https://github.com/midhey/averra-cms/commit/a963356d54925ecd02df1f52dcb29544e587fe53))
* **admin:** add MCP tokens screen ([2b6cf64](https://github.com/midhey/averra-cms/commit/2b6cf64fd7100350748dd5c045a6e13688b29f96))
* **admin:** add navigation between sites and pages ([34981ec](https://github.com/midhey/averra-cms/commit/34981ec7bd495f4639493325553632a355f0fc06))
* **admin:** add profile screen, members table and role-aware UI ([2880574](https://github.com/midhey/averra-cms/commit/2880574dce33943815d946673c7adcb69f5a994a))
* **admin:** add site script screen and isolated sandbox preview ([7175d96](https://github.com/midhey/averra-cms/commit/7175d9696c03d6c5762f9c96f6e8883dcc561bdd))
* **admin:** add SMTP settings section to mail screen ([0015241](https://github.com/midhey/averra-cms/commit/0015241abf84738e99414ef7b8e951266d16422a))
* **admin:** build UI components on the new foundation ([e939545](https://github.com/midhey/averra-cms/commit/e939545acc7555d89e409fb65a626ad9b83da808))
* **admin:** edit behaviors and window settings ([401fea8](https://github.com/midhey/averra-cms/commit/401fea8343897c87995cff467a252db2ff09f778))
* **admin:** edit custom header and footer places ([3008757](https://github.com/midhey/averra-cms/commit/3008757a8ed66101543813b99c98660268c55633))
* **admin:** extend UI kit for the page editor ([fe884ef](https://github.com/midhey/averra-cms/commit/fe884efc254a44ca3782b2ab2034bf6c31cd458b))
* **admin:** rebuild page editor on the new UI ([5a5ce06](https://github.com/midhey/averra-cms/commit/5a5ce06f44997a779453f89df7dd1e5a5babe41c))
* **admin:** rebuild shell and screens on the new UI ([56ba521](https://github.com/midhey/averra-cms/commit/56ba5211d4a4eb6e21ff2a5c1f905dd5039c9d2d))
* **admin:** show installation status and site export ([29804c1](https://github.com/midhey/averra-cms/commit/29804c1774aa79394242223aeae34d55d41d0cb2))
* **admin:** show page title errors using the API schema ([1c5d792](https://github.com/midhey/averra-cms/commit/1c5d792695fd2afdd8f2bd4a8a8054ddb91c3c42))
* **admin:** show site build status in publish section ([5eba883](https://github.com/midhey/averra-cms/commit/5eba883b650eab04440bc48d36e8419778e4b614))
* **admin:** update the installation from the Status screen ([8e76779](https://github.com/midhey/averra-cms/commit/8e76779af71a424d775a99904de810e3e98502d8))
* **api:** accept an owner's update request and report release and update progress ([ef02aa0](https://github.com/midhey/averra-cms/commit/ef02aa05f6375475f5af1b548a230b2b6055d3bb))
* **api:** accept form submissions and manage leads ([33c5041](https://github.com/midhey/averra-cms/commit/33c50412b0cbb78211e2a4877cbbbc9606a689fe))
* **api:** add a media library with image uploads ([74bd13b](https://github.com/midhey/averra-cms/commit/74bd13bffdf96f3474edde1c118a8277a02fc0a8))
* **api:** add installation status and site export ([43c09b4](https://github.com/midhey/averra-cms/commit/43c09b4251bbdd2df5aa8fa8db175cace89ac208))
* **api:** add mailer, mail outbox, templates and SMTP transport ([acbc107](https://github.com/midhey/averra-cms/commit/acbc107373ddd8a453c5c22bcade1d4181427c9b))
* **api:** add page version history ([dcdbd34](https://github.com/midhey/averra-cms/commit/dcdbd348b71c82b06878106b0b6563a27924e298))
* **api:** add password reset and email invitations ([2a4c7a0](https://github.com/midhey/averra-cms/commit/2a4c7a0097b06c8244668413734766c68ac186ff))
* **api:** add recent leads endpoint for the site overview ([aff9f73](https://github.com/midhey/averra-cms/commit/aff9f7344d8b92f6cf1f5991d82b784f5f52cb95))
* **api:** add roles, profile and members management ([6c1b3cf](https://github.com/midhey/averra-cms/commit/6c1b3cfc211355df788783a63afb1044569fdadc))
* **api:** add sign-in, site permissions and MCP tokens ([1dbe46a](https://github.com/midhey/averra-cms/commit/1dbe46aab99e4a7fb6e931216c11567eedcbfb5b))
* **api:** add site and page creation ([8abe714](https://github.com/midhey/averra-cms/commit/8abe714d52d5ac7bf47ff4ddef344159436104f8))
* **api:** add token rights and token management routes ([0366201](https://github.com/midhey/averra-cms/commit/036620122890572794948b0ad25dbbd28781765c))
* **api:** build and release sites on the server ([11b4bb1](https://github.com/midhey/averra-cms/commit/11b4bb1ab99c83ab753428bc934585de25346216))
* **api:** harden lead consent, confirmation limit and storage ([608aae8](https://github.com/midhey/averra-cms/commit/608aae837b984692d324014b7b6ce8cbcd0b4465))
* **api:** make SMTP settings editable in admin ([954417b](https://github.com/midhey/averra-cms/commit/954417b2e9b334a4ff72a377f21dd496eaa91bdc))
* **api:** return a site with its theme ([26fd685](https://github.com/midhey/averra-cms/commit/26fd685f18dc704103412eb316b0a27313ab4ebc))
* **api:** store and export custom header and footer places ([3176b8b](https://github.com/midhey/averra-cms/commit/3176b8b9f12355d86c98301e5967931c0171ac22))
* **api:** store and export window settings and behaviors ([087ea1e](https://github.com/midhey/averra-cms/commit/087ea1edfa2e4c0f3890b3c3b635c6127a4f7d46))
* **api:** store and publish the site script ([09e5134](https://github.com/midhey/averra-cms/commit/09e51344a832ffa9b99aed97b85096139c2aeffa))
* **api:** store header and footer settings, restrict look to owner ([deccd88](https://github.com/midhey/averra-cms/commit/deccd882edb7f5c82302c7e228587e19f4618f4f))
* **api:** version the page title on publish ([fe6196d](https://github.com/midhey/averra-cms/commit/fe6196d0f4c7160c9ef4e66bdc78c2435fb533b0))
* **blocks:** add a Picture component and an image in Hero ([7aa02b7](https://github.com/midhey/averra-cms/commit/7aa02b734d0eae384a71374c4db2d3fb6224da44))
* **blocks:** add ready-made behaviors and configurable window ([c4a1dba](https://github.com/midhey/averra-cms/commit/c4a1dba3678cd77425332532906417e251d202ae))
* **blocks:** render configurable site header and footer ([cb897aa](https://github.com/midhey/averra-cms/commit/cb897aa8673b7e9ab623512d27dd0e4830a1c006))
* **blocks:** render custom header and footer places ([297499f](https://github.com/midhey/averra-cms/commit/297499fac1591564ee394172450e731132cd298e))
* **blocks:** render form block with client-side submission ([2e93f3e](https://github.com/midhey/averra-cms/commit/2e93f3e281afe841be009f976cf7c5a3dbd3e29c))
* **blocks:** run custom block scripts as files without inline JS ([eb86b2e](https://github.com/midhey/averra-cms/commit/eb86b2e0fb2bcf21e363aa8bdaeab69f46d17f93))
* build the demo landing page from blocks ([3d3d188](https://github.com/midhey/averra-cms/commit/3d3d1881b6c22f6184e47c46aea377c7c131e70e))
* custom blocks with fields, template and styles ([c7f1758](https://github.com/midhey/averra-cms/commit/c7f1758e517939218e5e9ed533909fffb17acf3a))
* **custom-blocks:** manage custom blocks through MCP ([0690620](https://github.com/midhey/averra-cms/commit/06906203e16954dc548baf752191d98563e1b13a))
* **deploy:** add averra.sh for updates and backups and fleet command ([8f88fd7](https://github.com/midhey/averra-cms/commit/8f88fd7bed004d4b9b0b6b7ffef776388db39dcc))
* **deploy:** add redirect domains that 301 to the site in the installer ([ce42214](https://github.com/midhey/averra-cms/commit/ce4221417df20ebc5502cd1f9d4799ca0e703d1a))
* **deploy:** add VPS install with Docker Compose and Caddy ([107d45d](https://github.com/midhey/averra-cms/commit/107d45d8bcadc83e01dd0822c857cdff7ab9df36))
* **deploy:** check for new releases and take update requests from the admin on the host ([a5200f9](https://github.com/midhey/averra-cms/commit/a5200f9be5659130d746f2fe2bc84032c6bb9ae6))
* **deploy:** finish an update interrupted by a reboot on server start ([b856592](https://github.com/midhey/averra-cms/commit/b85659294f2c5bc5ebb1a93c96f8b5cb9002b275))
* **deploy:** support external PostgreSQL in install and update scripts ([c6ea9ce](https://github.com/midhey/averra-cms/commit/c6ea9cebc157cf9075b870eaa5222a46aa7fdcf5))
* **docs:** add Starlight documentation site ([7dcd039](https://github.com/midhey/averra-cms/commit/7dcd039edf25321992054e91fbda75eda156ad8d))
* **examples:** add the le-english site as the first custom blocks set ([24b1115](https://github.com/midhey/averra-cms/commit/24b11159aa14de5f63e9ab3f98a53680f18ae77a))
* **forms:** validate a contact by the chosen contact method ([aaf39df](https://github.com/midhey/averra-cms/commit/aaf39df87247a19231c10997937634e124aa4ed2))
* **mcp:** add an MCP server for building landing pages with AI ([036e269](https://github.com/midhey/averra-cms/commit/036e2699e92d65ca6dca039120af583f2acc5d68))
* **mcp:** align custom block rules with header and footer places ([160d32a](https://github.com/midhey/averra-cms/commit/160d32a655ed63bc8c41cacf849e6e62f8cf3e33))
* **mcp:** align custom block rules with scripts and CSP ([faf8ddc](https://github.com/midhey/averra-cms/commit/faf8ddcf06ad406f70ed2ed2467d336c52990511))
* **mcp:** expose extended header and footer settings ([4acd09a](https://github.com/midhey/averra-cms/commit/4acd09a5edb41495e72e4ea20577deced5b8a949))
* **mcp:** pass the API token from the environment ([bb4a6fb](https://github.com/midhey/averra-cms/commit/bb4a6fbc2bd69049b60cb30ef896b95075aa5119))
* **mcp:** report the product version from the root package.json ([6752d07](https://github.com/midhey/averra-cms/commit/6752d0709bdb6836c63bbb05a7526b7883fdaa8a))
* **mcp:** respect token rights in tools ([82e8058](https://github.com/midhey/averra-cms/commit/82e8058cc68d48ca94909338335b786180a4eb36))
* **mcp:** show block examples to the model ([3a5ffc5](https://github.com/midhey/averra-cms/commit/3a5ffc5e3c4fe460da21f2fe83871545deca647e))
* **renderer:** pass header and footer settings to the page ([018b415](https://github.com/midhey/averra-cms/commit/018b415126f23345d439078dc0dac5c28ce9f9e8))
* **renderer:** render media library images on pages ([c90553f](https://github.com/midhey/averra-cms/commit/c90553fed79be0a3476809399a640076b632ad28))
* **renderer:** serve site scripts as hashed files and write the site CSP ([750394e](https://github.com/midhey/averra-cms/commit/750394e53b732b15eaa4269a2cfd2fa0a241e9e6))
* **renderer:** support relative links for server-side release builds ([d6261ac](https://github.com/midhey/averra-cms/commit/d6261acf90dc7ddf3a11d56feb2d6410a14beffe))
* **renderer:** wire form block into published pages and MCP tools ([5da6b69](https://github.com/midhey/averra-cms/commit/5da6b69cf476d4344cd1c4b728b93820ba304984))
* run one site per installation and drop the site picker ([2946105](https://github.com/midhey/averra-cms/commit/2946105e5223f69363acc012ddc8d46664a8419e))
* **schema:** add API token rights schemas ([d5e3818](https://github.com/midhey/averra-cms/commit/d5e38186f92f43cef2d6477607744da9069562ac))
* **schema:** add block and page schemas ([2f750ce](https://github.com/midhey/averra-cms/commit/2f750ce4cbe24101305f872817993b7a028d0e4d))
* **schema:** add block descriptions, variant sketches and page block limit ([42e1607](https://github.com/midhey/averra-cms/commit/42e16072ce90c9aeb6eef936bfb09936d1ed78ed))
* **schema:** add block examples and a shared API error format ([d12cee8](https://github.com/midhey/averra-cms/commit/d12cee8d074f438b87c32697549131ad3df760b0))
* **schema:** add custom header and footer places ([f3d97df](https://github.com/midhey/averra-cms/commit/f3d97df18e7a806bb713082ef61f7e8b64210d2f))
* **schema:** add form block and lead submission schemas ([0ea1868](https://github.com/midhey/averra-cms/commit/0ea1868750f721482edda8b113f41670dfeebd2b))
* **schema:** add header and footer settings, footer look and link targets ([40bf889](https://github.com/midhey/averra-cms/commit/40bf8897781160686509c1f0bfaa40f39d68df98))
* **schema:** add installation status and export contracts ([d1910e8](https://github.com/midhey/averra-cms/commit/d1910e8561a9620b10777a92ea97d971814e4245))
* **schema:** add mail outbox and test mail contracts ([428213b](https://github.com/midhey/averra-cms/commit/428213b5003c7c7c09be93b9d70f592b3d8b0ce3))
* **schema:** add media schema and an image in the hero block ([dab0f47](https://github.com/midhey/averra-cms/commit/dab0f479a9f9da2c070f2b3ea41741772db700d7))
* **schema:** add page slug, new page and site schemas ([fde718f](https://github.com/midhey/averra-cms/commit/fde718fc2d27ac909a67fc8abf18142d57e4cfbb))
* **schema:** add password reset and invitation contracts ([c6e7228](https://github.com/midhey/averra-cms/commit/c6e7228c9ac7be574276e4751da586ccd43f6229))
* **schema:** add publish build contract ([6c7f9fd](https://github.com/midhey/averra-cms/commit/6c7f9fd1cd3b0f25ad2515c2183900781c9f5af4))
* **schema:** add sign-in, role and token schemas ([35e8477](https://github.com/midhey/averra-cms/commit/35e847738bf1b3a29e0073065ab125fffed907e2))
* **schema:** add site script and CSP schemas ([2f6f5c1](https://github.com/midhey/averra-cms/commit/2f6f5c1d3ff0cb00bd6c14472596376e350d2de8))
* **schema:** add site window settings, behaviors and theme fonts ([d4ce20c](https://github.com/midhey/averra-cms/commit/d4ce20cd25ccf5e26b45e9fa80d519040632c5fc))
* **schema:** add SMTP settings contracts ([d36e4e1](https://github.com/midhey/averra-cms/commit/d36e4e1bdc0a897ca0dad516d2b344a7924e6a50))
* **schema:** add theme schema and demo landing page ([74cbb14](https://github.com/midhey/averra-cms/commit/74cbb146df1b4a4692ef226a421281fcd704c912))
* **schema:** reject line breaks in form choice options ([547edf3](https://github.com/midhey/averra-cms/commit/547edf37f301cd2d612c7403a132cd22be180612))
* **settings:** let legal-pages replace an existing draft on request ([00c3db1](https://github.com/midhey/averra-cms/commit/00c3db19fd965d2b92801afc2926868831e4c2fb))
* **status:** report external database in installation status ([c514114](https://github.com/midhey/averra-cms/commit/c5141142c9b5aaad60f2284841aaf85dfa651dc8))
* store sites in the database and build the landing page from the API ([fbebc8b](https://github.com/midhey/averra-cms/commit/fbebc8bb8678049f0504ef0a04141e6ffbacce29))
* **theme:** add Caveat and Playfair Display fonts and extend theme settings ([ebbaba5](https://github.com/midhey/averra-cms/commit/ebbaba5e2ed73975b6e2487c3d1ad077aa565c82))
* **tokens:** grant API tokens the right to draft custom blocks ([da669c1](https://github.com/midhey/averra-cms/commit/da669c1896e2cf37523c96ae28a0492974735fc4))
* **ui:** add frontend-kit based design foundation package ([0264d35](https://github.com/midhey/averra-cms/commit/0264d359285c849ad4e41a16d83452a637c519f7))
* **ui:** add layout mixins for admin screens ([42c42b6](https://github.com/midhey/averra-cms/commit/42c42b60aec547f32a0e8a8ac065d48d228da452))


### Bug Fixes

* **admin:** address stage 2 review findings ([b052e85](https://github.com/midhey/averra-cms/commit/b052e85d6b07afe7c1e27a172e353cb6b4278b55))
* **admin:** center screen content and match the focus ring on invalid fields ([2be7e66](https://github.com/midhey/averra-cms/commit/2be7e66d4e4ae3f0bcfc865681e264e3e0b907bf))
* **admin:** draw the field focus ring over the border ([620224a](https://github.com/midhey/averra-cms/commit/620224a1cc1120de3f0c8de4ace3ab9f97ec8aa2))
* **admin:** fix buttons, phone layout and tables, add contrast checks ([983fe52](https://github.com/midhey/averra-cms/commit/983fe52259627d90365856f85ef89f1f6a4a4822))
* **admin:** fix small screen bugs across admin screens ([b4a086a](https://github.com/midhey/averra-cms/commit/b4a086a3c49de98805e933d0fd47dc1c26f7b8fe))
* **admin:** fix small screen, dialog and editor issues from the run ([f134d83](https://github.com/midhey/averra-cms/commit/f134d8361f16806b3df9e6bcbeaa0277b9fa42fd))
* **admin:** flag damaged reset links and show the mail link warning ([27d6a2e](https://github.com/midhey/averra-cms/commit/27d6a2ee69f28aec9117888be400e79fc251de70))
* **admin:** handle download and build format edge cases ([69f635f](https://github.com/midhey/averra-cms/commit/69f635f87740950dea565a8e9da7b358fa485274))
* **admin:** keep focus and Esc behavior in dialogs, polish tokens and mail screens ([a100993](https://github.com/midhey/averra-cms/commit/a10099377403506306673d6a8f1922ef45e24817))
* **admin:** polish lead card and leads screen layout ([3a437dc](https://github.com/midhey/averra-cms/commit/3a437dc8adbb23e4b0f4c9a735d0741f6b4d2f36))
* **admin:** polish redesigned screens, editor and UI kit ([a4de816](https://github.com/midhey/averra-cms/commit/a4de8169117f749eee72496e9582cafc6a12f036))
* **admin:** resolve look conflicts, sandbox preview and CSP handling ([b9cfc44](https://github.com/midhey/averra-cms/commit/b9cfc44972df23709a6d7ca577c7f942322e7c11))
* **admin:** show the server command and mail docs link for password reset ([d7b28c1](https://github.com/midhey/averra-cms/commit/d7b28c1a377a45cc0d2343226d45630f07701194))
* **api:** address stage 2 review findings ([c62cf98](https://github.com/midhey/averra-cms/commit/c62cf98aaee0ad654918e13dde0b0b9c83a4e883))
* **api:** fix media usage, mail templates, header and custom block edge cases ([506dc5b](https://github.com/midhey/averra-cms/commit/506dc5bbffb62d3c6cad8b1176306e5ec295a6f8))
* **api:** lock header and footer look to owner and tighten site settings checks ([90bfaf9](https://github.com/midhey/averra-cms/commit/90bfaf9b08debd7e899d5e7cf4cab1ebe34afca4))
* **api:** log Better Auth errors safely and clarify reset token storage ([fa6e990](https://github.com/midhey/averra-cms/commit/fa6e990b028be9d02801648ba116332ac0205032))
* **api:** recognize fullwidth dev secret variants and report unknown arguments as typed ([ca7eccf](https://github.com/midhey/averra-cms/commit/ca7eccf26b2e02215f26e4e3e64ec5469e993835))
* **api:** reject dev secret variants and unknown startup arguments ([340f1a2](https://github.com/midhey/averra-cms/commit/340f1a2c624a5b4231bc1b74a9e8b271b249b106))
* **api:** run on the dev secret only in explicit development mode ([e11e772](https://github.com/midhey/averra-cms/commit/e11e7728748c572947fe736224712396bdf564e1))
* **api:** tighten leads export, site export and release build ([a966c39](https://github.com/midhey/averra-cms/commit/a966c399b741b44bd89e9aa036304ea90093e7f4))
* **api:** tighten token access and telegram channel handling for run leftovers ([8a89084](https://github.com/midhey/averra-cms/commit/8a89084a78b4bcc52f7e253ecf34af0224f17e72))
* **api:** treat MAIL FROM rejections as server failures ([225f99f](https://github.com/midhey/averra-cms/commit/225f99fd6d6af587c9411addccc1a5e83ef6216e))
* **api:** warn when mail links point to localhost ([31760a3](https://github.com/midhey/averra-cms/commit/31760a385f074e6c63f04f85645217fea45eeb73))
* **blocks:** harden custom block html and form schema ([aaa6356](https://github.com/midhey/averra-cms/commit/aaa635682289db385af21ce0e14c3cc230e67ee4))
* **blocks:** harden custom scripts, places and header rendering ([e2fd834](https://github.com/midhey/averra-cms/commit/e2fd834d892ad11c8a53e677394b535a12337d18))
* **blocks:** keep the anchor section top below a tall sticky header ([9276337](https://github.com/midhey/averra-cms/commit/92763379cec49e59f248d3d24e69f17bd5c95525))
* **blocks:** sanitize custom block HTML on every render with parse5 ([d472b2c](https://github.com/midhey/averra-cms/commit/d472b2c4769c71b2a1065bd676821daa17733902))
* **custom-blocks:** check markup inside raw blocks and tokenize like LiquidJS ([8b411ae](https://github.com/midhey/averra-cms/commit/8b411aea652fb1ccd6d973e986243686ed75f6bc))
* **deploy:** harden install and averra scripts for updates and backups ([82b2077](https://github.com/midhey/averra-cms/commit/82b2077aa9376cf184a699b9c5e0323fdc6711fe))
* **deploy:** keep the fresh backup within BACKUP_KEEP regardless of name order ([8b7d253](https://github.com/midhey/averra-cms/commit/8b7d2533fd79add3d82516db6dd86f0f487d436d))
* **deploy:** pull public GHCR images without a token and explain pull failures ([90c5894](https://github.com/midhey/averra-cms/commit/90c5894bb38d97229bf5a083e48026c341f08a55))
* **deploy:** tell a private GHCR package apart from a missing version when pulling images ([7b9b6fc](https://github.com/midhey/averra-cms/commit/7b9b6fc857f43ebfc5f8e1a9009c8334e2a80e9e))
* **examples:** fix le-english migration errors ([e32f98d](https://github.com/midhey/averra-cms/commit/e32f98d703b0e00c506ad7991393a01784dc6951))
* **examples:** polish le-english blocks and importer ([48791b0](https://github.com/midhey/averra-cms/commit/48791b0766ea2eb27fabe352f91a9e93169fb8b0))
* harden SVG sizing and polish the video block ([382eccf](https://github.com/midhey/averra-cms/commit/382eccf4fd1d044299ac9c47d391d7e9c2f308e8))
* **header:** polish sticky menu row, header and footer editors ([9fa4340](https://github.com/midhey/averra-cms/commit/9fa4340d10f122575ea175afef80b26d0f120468))
* **leads:** share the form title line between the lead mail and its template ([e2dd442](https://github.com/midhey/averra-cms/commit/e2dd442f653e0f35cfbe925d8b3fa741a948ff30))
* **mcp:** warn that saving a custom block draft replaces the whole draft ([5d5a0b2](https://github.com/midhey/averra-cms/commit/5d5a0b20be09302426d52444c9754a688e383432))
* **members:** count active tokens per member and warn on owner demotion ([041f589](https://github.com/midhey/averra-cms/commit/041f5899995616c3fe06285d4412c09add2d1329))
* polish landing blocks, theme contrast, SVG lengths and contact checks ([e261bac](https://github.com/midhey/averra-cms/commit/e261baccf24ce86d798b20e788aa7b2630acc9f6))
* **renderer:** show published changes in dev without a restart ([a1a95ef](https://github.com/midhey/averra-cms/commit/a1a95ef8817aeae652173341357f5e0d456681a7))
* **renderer:** show the demo site in dev without CMS_SITE_ID ([57c74f4](https://github.com/midhey/averra-cms/commit/57c74f414f362f50e90cb7b1821fa21b3b782fb2))
* **seo:** match 8- and +7-phones and keep bracketed notes in real addresses ([641b80e](https://github.com/midhey/averra-cms/commit/641b80e1d94ede797226a6a96df955cc319a841a))
* settle accumulated review minors across API, admin, renderer and docs ([f80cb7b](https://github.com/midhey/averra-cms/commit/f80cb7bdba5de5d52ccb5f9ed45988618e4b73dc))
* settle cookie notice and privacy policy minors ([10d280b](https://github.com/midhey/averra-cms/commit/10d280bb1400a653db74b99023792cb809fc79f6))
* settle step 3.16 minors across API, admin, renderer and deploy ([04034b9](https://github.com/midhey/averra-cms/commit/04034b9a315414fbe7b9d3836b078dfbe9aeb6e8))
* settle step 3.19 minors across API, admin, blocks and docs ([6999d61](https://github.com/midhey/averra-cms/commit/6999d6114fd7a1bb5548e033e9bd411f984700dc))
* settle Telegram binder and notification minors ([309d9fe](https://github.com/midhey/averra-cms/commit/309d9fe1e80f3b07a38a75776c9270f18c8f6d83))
* **theme:** show the worst failing contrast pair on each color row ([e91a3f3](https://github.com/midhey/averra-cms/commit/e91a3f302106c9cb538dd5a40ae0015dfb4eb066))
* tighten Telegram proxy validation and binder handling in notifications ([f0867e8](https://github.com/midhey/averra-cms/commit/f0867e8471b5706631ae72180334edcc660012d8))
* **ui:** improve contrast and base tokens for admin controls ([33c1cc1](https://github.com/midhey/averra-cms/commit/33c1cc1923be6b96c4a6880a562d348feb0c8a72))
* **ui:** polish foundation styles and theme test ([29d38a5](https://github.com/midhey/averra-cms/commit/29d38a5a8f4bff395d04799878c60d011a9ec04f))
* **ui:** tighten design token checks ([bfef2b7](https://github.com/midhey/averra-cms/commit/bfef2b7fbe0b6c1f3f704fd0b0b29c19c88a52f7))
* **update:** account for every release between the installed and latest version ([96b6d94](https://github.com/midhey/averra-cms/commit/96b6d94764dac12d5110448fada3d9445535bd8c))
