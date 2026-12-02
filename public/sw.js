'use strict';

const TXT_READER_SERVICE_WORKER_PASS = 'v590-service-worker-offline-shell-pass';
const TXT_READER_SYSTEM_UPDATE_PERMISSION_PASS = 'v787-system-update-subadmin-permission-pass';
const STATIC_CACHE_KEY_NORMALIZATION_PASS = 'v592-service-worker-cache-key-normalization-pass';
const EXECUTABLE_NETWORK_REFRESH_PASS = 'v799-service-worker-executable-network-refresh-pass';
const DEFERRED_UI_RUNTIME_CACHE_PASS = 'v805-deferred-ui-runtime-cache-pass';
const PRECACHE_BOUNDED_CONCURRENCY_PASS = 'v805-precache-bounded-concurrency-pass';
const TXT_READER_MULTI_TAB_UPDATE_PASS = 'v638-service-worker-bounded-client-state-pass';
const TXT_READER_NAVIGATION_STATE_BEST_EFFORT_PASS = 'v674-service-worker-navigation-state-best-effort-pass';
const BUILD = 'rebuild-v1222';
const CACHE_PREFIX = 'txt-reader-static-';
// Generated from current JS/CSS content by refresh_permission_assets.
// The build is also bumped for every release; this revision prevents an
// updated worker from reusing stale entries after an accidental same-build publish.
const STATIC_ASSET_REVISION = 'e1bbfc36556f';
const STATIC_CACHE = `${CACHE_PREFIX}${BUILD}-${STATIC_ASSET_REVISION}`;
const READER_SHELL_CACHE = `txt-reader-offline-shell-${BUILD}-${STATIC_ASSET_REVISION}`;
const LOCAL_APP_CACHE = `txt-reader-local-app-${BUILD}-${STATIC_ASSET_REVISION}`;
// PWA_CONTENT_HASHES_START
const PWA_CONTENT_HASHES = Object.freeze({"/fragments/app-shell.html":[7991,"072f40b53080358508bd1b7acc52bd44fcd5e884f33ed7a88d6cc5b5257fcf05"],"/fragments/deferred-ui.html":[108512,"ddf8b5a158b30af4a3f84106c02c11f640e493b63518767352a34a0cad05d2a5"],"/fragments/deferred/bookmarks.html":[1052,"71cabbd25c3aa48eec02f73f689b75b74b74ad243e596135945b1ea6ee08644b"],"/fragments/deferred/devtools.html":[22576,"4287186853b5a4736b33b0664d58961b549b76f842cf866eb41c3a1a4620df90"],"/fragments/deferred/read-data.html":[1970,"423f864d14b635d209f5c5b0364693017899500f7f7935eb67cf423624c237fe"],"/fragments/deferred/search.html":[4591,"a15d4d5e4903412aa112260e60c429be92b5305c5d2a6635496b89c71190e169"],"/fragments/deferred/settings.html":[113509,"18ed560180ebd4f9972e49e0d1d6f496b4141f8fc86fe122715d9273558f83ce"],"/fragments/library-shell.html":[25014,"125d9b47efd3fa3c146aa78695bb497b11042fb4412d0715d8653a9afd4dcba3"],"/scripts/admin-users.js":[28536,"887ec8d48fb9ab7824da24e9b5f91eeadde3968446683bda430308338b2e2f86"],"/scripts/admin/actions.js":[11140,"0e12fcaa925c49a2e32ababde322916531d9d4528d7e14723717cefd223c6b8f"],"/scripts/admin/audit-actions.js":[1619,"58acca4335797d3b1b97f23e5546786cde4ebfb66acaa0f2761263bef88aee7e"],"/scripts/admin/audit.js":[938,"a42c04f42388b83a9fd19244a4195ed3d385bbd8ae076cffc50461b892255df5"],"/scripts/admin/core.js":[3938,"4289b819dcdf82c3ad52cde7201d23ae3c0059ca170d126a6e4acfda29bc3741"],"/scripts/admin/credential.js":[2398,"efb3f5ad46b52d61abe2c9d7e52dbf0e0aed282bf5a635d45b46e7d7a474b14a"],"/scripts/admin/dialogs.js":[1789,"61749224a549a2acde6bf810e85b04e3b67a2e7906fff78ecf85467c90745c4c"],"/scripts/admin/download-policy.js":[4507,"5b7bbbc7614d7f9260f4ff87e1abf3502cab57a2b71940f9820650cf71dfd190"],"/scripts/admin/feature-permissions.js":[7459,"7e4a8b082791b0ad1afb62b691889627809697a86b233ff94cdcf02689b6c1df"],"/scripts/admin/form-workflow.js":[9048,"ab478f76c2e88ae2c4df29757820400ff1284da2bd322aa38c0611a81cbfa67a"],"/scripts/admin/illustrated-presets.js":[6808,"990727426f059575c4b0883ef0658177c984db200a90075269b814fb60cbce95"],"/scripts/admin/library-cleanup-bulk.js":[9997,"3482474632868e4d80001faa30a19c06f6c0f5f6996aec3268cec6f252dd65d5"],"/scripts/admin/library-cleanup.js":[35538,"21f2f7a42ba5fb02fe33cdbef4304e714ecc3cb76470fd2d8b37c4b61fe31399"],"/scripts/admin/library-organization.js":[9238,"7ef182ed44bcdf710a8bd6cff4f6e0f5cae9259d03ce9127c3170328db22176f"],"/scripts/admin/metadata-provider-guide.mjs":[14079,"fea7a5b1912ee963e32661ffa2ece5a645f44c71586dfe9af0d6dc86dc862d8a"],"/scripts/admin/metadata.mjs":[54038,"7aafbe61ccc639843494efc4c20be88cb3915316a86ba745f7dab38f8933b22d"],"/scripts/admin/ops.js":[37973,"215f6483791136adfb1e95aad26b52b2e1d2c1b39126a0f814d71922abbd1af0"],"/scripts/admin/permissions.js":[24155,"e3ac684dcf248cadbb980d3f6b87c6ba13200771239a4aa3003f2df83a5f788b"],"/scripts/admin/sections.js":[5232,"babb7af66e80b11f395dd063c88900d3de827a64d48f2b135a329019137c0c56"],"/scripts/admin/signup-actions.js":[5101,"581c66f27062c765bcf257e3ccdba8069ccc3995feb2cc9dd4a8725a0919f6a3"],"/scripts/admin/signup.js":[2057,"4972ac7f436b4f08318e45d9a1eed16cc887b031d3b76d3d6a282eeb93c7c462"],"/scripts/admin/site-language-runtime.mjs":[2558,"d49e65cd86454883e492764fb2ebdcd91f16d0df65f020c2bec3ae54d720de89"],"/scripts/admin/site-languages.js":[13837,"102328a975b66447a3d2a4d8bc06476018c9a3bb97a7f1a091819b36538393fe"],"/scripts/admin/site-notice.js":[5551,"2ce1548ec2fe7b21a60b12891db38293c8cbf23e506898efac9bea5336732742"],"/scripts/admin/state-actions.js":[7011,"157bf52a36fba3d3b10a0457bcce90d33684356803d2b4f87f2be65e636cf572"],"/scripts/admin/state.js":[1004,"d965a4ccc16fa3dcecf6f6181ea66e316c4094db9dc03befe480d88d9d8226fc"],"/scripts/admin/users.js":[3328,"fab87811f9b0fd0c1773d8e9ad38413c08f0ea657ae19960dcd959efb4d3cf22"],"/scripts/entry-router.js":[483,"1ee4be56d6a152218b2f4ba56e9253c6ce3eba6db19b917cf6c4af9c619ba3b2"],"/scripts/keyboard-navigation.js":[5654,"75830a2ca7ac5b8d90ce29bdd7b82cba7c7f06ab7a10ac8ae048119cdca1f5c5"],"/scripts/language-bootstrap/ar.mjs":[4034,"54e05cfc65f00b0143ce21ffc7566ad728067bf1e0dea760c0cbae9a5cd1d9f0"],"/scripts/language-bootstrap/cs.mjs":[3390,"639c2aa69530a19e928632ad099e357af8c5bd4d5e24d3cbdffcd30e636f992b"],"/scripts/language-bootstrap/de.mjs":[3513,"41824db6adfebd40547d174a6d3d8a9e993dc48064f40e18eed8da2294b5168c"],"/scripts/language-bootstrap/el.mjs":[4581,"b4fb1e681f4e179e6362e27913b94326b84bcedc8ac186c4dfeac9d87191ef20"],"/scripts/language-bootstrap/es.mjs":[3556,"bc8519dc6fa2ed4e305eefd4c49ddeab7195785f549ee81e4b89b2ea7bc5a913"],"/scripts/language-bootstrap/fr.mjs":[3545,"628e0fe7335753ffbd5c9b45dec9610d4f5f43cc7458a1761d2fd6b34f4a4d8b"],"/scripts/language-bootstrap/hi.mjs":[4871,"4209a45977d0aaba8c5ccb136beb6b49418aa6107f9c29d611fd6ea8d8649821"],"/scripts/language-bootstrap/id.mjs":[3250,"a2279eb2db087029b58f1d6e67f8e5f4124ae77cadfdf8e4a2ea179b39932e99"],"/scripts/language-bootstrap/it.mjs":[3386,"cd7602778f5993ced6511e714d2d4e65c87afa75fcd5dc90ca0a6e0af1148d81"],"/scripts/language-bootstrap/ms.mjs":[3321,"7e1e22ad3b132b56c00dc62df39c5874f6244db8b19ca23a91cf9df25cc862d2"],"/scripts/language-bootstrap/nl.mjs":[3336,"6b2c8bff22e0cfa87000ddc54b0f478c33f80019d9112441d9e5260b77bdd947"],"/scripts/language-bootstrap/pl.mjs":[3389,"3b8435983364f9c39b47b451253fe45bb9ffcb0f1b73e5de1e95148616fded9c"],"/scripts/language-bootstrap/pt-br.mjs":[3395,"5cb619d2628f5f77a91cf61c5204ee8ff6d04bd8e75d6362b6131f46a0aeb312"],"/scripts/language-bootstrap/ro.mjs":[3465,"3000f53238ae351e73cfd0f55bfb0638c16007c80b57a0288d07d6bcf1cbba71"],"/scripts/language-bootstrap/ru.mjs":[4261,"c55aeaa4f3bd04eb2b65f81f4475b9a5cd0be6b96018b92f2a0f89505ce8218d"],"/scripts/language-bootstrap/sv.mjs":[3352,"8ae43f85363fb39106652f26a67c99c0a0a26748c7b72fef3c3a1bc550ddc5d8"],"/scripts/language-bootstrap/th.mjs":[5167,"bf77b22a1680ab79ab7d4b977d230cf0a3a37a4afa4c980147185af3847098aa"],"/scripts/language-bootstrap/tr.mjs":[3390,"11f80a335881029216a0d04b28b7f97d2f4eaa02885d849a96a0e81e39f93782"],"/scripts/language-bootstrap/uk.mjs":[4286,"88aa733aa56311a81fc479e7d8c29c43eca1092e3044e591f1efeeb65022d543"],"/scripts/language-bootstrap/vi.mjs":[3699,"a6c2d033006531d103a455991bf9757d69c3ac863be8de680298514038470c64"],"/scripts/local-appearance-boot.js":[6362,"c9c002b1226b9d7d1d76806b86c50e08b9269422397afdd2c07b4de2e00984f6"],"/scripts/login.js":[11146,"d436d1f2f37ce1afd3687814ec9f3bfe45a0fbbee89b14540c1fa7be6b476478"],"/scripts/metadata-entry-guard.js":[1968,"c89adcd71fc357651115a56c94a80ad78bd31ac89eee1893f2ed89c05f8fb1c1"],"/scripts/non-auth-autofill-guard.js":[14938,"5c4dae943667ea70b7af9573e8dbf14027272e3a411fa56f871dda2d103f1123"],"/scripts/offline-language/ar.mjs":[665533,"3a7d3aba183625abaec9d61b70b2d6c96b924eec5cc5146f491ea898b13f0177"],"/scripts/offline-language/cs.mjs":[566393,"4442b5dc20e813336f6356c9cbe2c89019132115619fafdb343641f3ef615baa"],"/scripts/offline-language/de.mjs":[585642,"11931c25fb65a363b96786dfe34042db281aa50aaea6768c73d39517212569e6"],"/scripts/offline-language/el.mjs":[812340,"0c5efb1cb73611c65472f48b99507900f9daea467eb6b70a889cc4e634da0989"],"/scripts/offline-language/es.mjs":[588132,"3de97f4c22dcf99f7aa930bdd7698e9db82097f85a3afcce00cc8256f8bf87fc"],"/scripts/offline-language/fr.mjs":[600221,"f70b5a30bf8a82078869da529c180b580e3698c39be35d8ed3934117e475b354"],"/scripts/offline-language/hi.mjs":[880195,"13f767cd91d4296cb304ba2e4a0160308ddd623011eda2c9d634d0daa1763042"],"/scripts/offline-language/id.mjs":[544916,"2d6ce12f20b31599ca2053faab53992db9cd0cce351be0dbcaff3ab5dba42c75"],"/scripts/offline-language/it.mjs":[581458,"3cbc81860f4fb9c51fff495fa570b2ea4a75ff5683df637d32a75df0b3b7415b"],"/scripts/offline-language/ja.mjs":[618725,"74690371a767cba078bc23a248c6085196477beaf496a16926b343f327ec56ad"],"/scripts/offline-language/ms.mjs":[549876,"cacc12cb48fc2759e4980b513b4b87d6bbd77a14d50d722f412aec30434b0f48"],"/scripts/offline-language/nl.mjs":[564872,"c5659fcb63bbe19599f3b835d28d141233400eeb7a6ac2f8a400ac75bd2ddc63"],"/scripts/offline-language/pl.mjs":[573108,"a31317a68ce0fc390715c895e981890335cdc02fb3cc20381876cc9761fa24e1"],"/scripts/offline-language/pt-br.mjs":[575537,"60fe2938c296ad920d90b8073fbb6aba7cfb337392be7447d645bdc336618787"],"/scripts/offline-language/ro.mjs":[580118,"986fc76df872b33ee1409ac11c47ca8167667440d9ae1833883767ecc3b3a550"],"/scripts/offline-language/ru.mjs":[762707,"9b00f5974c8418e78385902723503cb1ed9af7ed9df1580c7434caf232248ed6"],"/scripts/offline-language/sv.mjs":[552491,"6490369f9c78448bd0d10377c093fdffd3c2030716a273f783d9400a59b75e52"],"/scripts/offline-language/th.mjs":[856533,"04abc5411acd00b351bedd028923bb3b8d8a60fd6f7bd6918e93f0c39c1826a4"],"/scripts/offline-language/tr.mjs":[564314,"48760eb32b928185d1d25d1dcbb91619505f7327860ec407fd44e82cff6174e4"],"/scripts/offline-language/uk.mjs":[750325,"4be03e2d2b74057b4c11fd0e6223ae5197086ee85444a8b91c2b57f613d52f7c"],"/scripts/offline-language/vi.mjs":[622795,"f52ae7f466be1e0e374d647d97fe716bf7b94e889178fdb7e67b5bf8c994306b"],"/scripts/offline-language/zh-cn.mjs":[508247,"269972097701733bfadbb55bf8067c18418fc6f0f7c22bcdee3ea345af13eeb7"],"/scripts/offline-language/zh-tw.mjs":[509913,"e48e53204e98815025680471a813640bb427296aa7e069d1a8b011c32e1a9e64"],"/scripts/pwa-status-bar.js":[1877,"3b15620a55c61f97c9c1140771a0229ef19e83c1351f9cd26a7f1ce25ad6c0ed"],"/scripts/reader-entry-guard.js":[4677,"462ae63a170b0a14386cdfb728a705d0edffd346cc6239944fa821f694e12962"],"/scripts/rebuild/bundles/chunk-24USXOIB.mjs":[89523,"b2941d9196be38214ad1d1d781ecdb073ea35e24fc073f62047d555aaab24474"],"/scripts/rebuild/bundles/chunk-2CJM66ET.mjs":[2561,"ecfa32d2ef36f841298bc92544c0ca564c9a05bdba546d069a01ebdca8ea56f3"],"/scripts/rebuild/bundles/chunk-2GJO6MK7.mjs":[4804,"2ef6d40319e2a511aee2dccdbcfc23c8e9c5e7d6934cff8b60746eb1ffe3a4ef"],"/scripts/rebuild/bundles/chunk-2MAWRVPY.mjs":[2662,"5be90a2a13854c229d1f955f1e00b0d645918019b82190cad035a30d143c130a"],"/scripts/rebuild/bundles/chunk-2N277XPU.mjs":[46606,"a8a2d691bc9bc06de91ed054c63391ba0349a288b8d3ced086afe96bf2690fab"],"/scripts/rebuild/bundles/chunk-2VUXH7XV.mjs":[2734,"2837c8b1158a09b1dd2ee9987ea4d037716c30e2b05bd7e8d3023a1400a69bea"],"/scripts/rebuild/bundles/chunk-34QKJOWF.mjs":[12288,"1985959680a62393a2222031b8d618f9361a6863b6ecac05ea6d9d1048f4ea4a"],"/scripts/rebuild/bundles/chunk-3DBOSBFW.mjs":[5992,"35567934cd3a5815428227eed3216be254ca556a2f4a1d33bbf91ffb383d9d14"],"/scripts/rebuild/bundles/chunk-3L22IXUL.mjs":[4283,"90845bc27d936f50b86a615e2d2e46ba63a83a5aa99cb8e74940924c67cf47f8"],"/scripts/rebuild/bundles/chunk-3YOQ6PSL.mjs":[3313,"226e73124a16e4d7be95116f342ddbf03fedea1cc366d096f5c584ab9070e1fd"],"/scripts/rebuild/bundles/chunk-42EPB6CB.mjs":[18340,"9a5b1278be04d14a3e4934aa74b4f65ea134b425e0724ee767f24e7d91d39295"],"/scripts/rebuild/bundles/chunk-4B4HVTP5.mjs":[1208,"39f0df6088a60aa0730cdb719d1638b7c53cc738288de33c2e9149647f5f9b1f"],"/scripts/rebuild/bundles/chunk-4GH6OH6L.mjs":[41923,"2262a6b064713b44b86c36897ba6682eff3b1d56deeb03546c0197fcf938477d"],"/scripts/rebuild/bundles/chunk-4IWMFEP3.mjs":[208736,"7490d53f5ea4f5df8572fceb7cdd6ce45e5d15fd05b06efd3434ff04195f6555"],"/scripts/rebuild/bundles/chunk-4PZ5NHOZ.mjs":[6981,"b5882aa8bc744d5b32e1f2fbb8373f261268cc79a8db294743637fb7d530969f"],"/scripts/rebuild/bundles/chunk-4YASNRV6.mjs":[1077,"18ef5ce889edaeb205f97e0e664d948d335fe5a5c585ac75f0caf48b8c57604e"],"/scripts/rebuild/bundles/chunk-54JU6TXL.mjs":[11311,"05cd183d6ba4e3d0522dbb3eb154ff0cab6c91b554b51090b9b027d49847365f"],"/scripts/rebuild/bundles/chunk-5CS4E5HU.mjs":[34880,"2af013abe69d4d9f520eb52ed54c6a151de1149cca886d51a190046009eae15b"],"/scripts/rebuild/bundles/chunk-5HP6MFZN.mjs":[19369,"ec9c97b7e7be9af41c609df4f87ae97f619b5769b15f9a9d44cf8c34a5c5de5f"],"/scripts/rebuild/bundles/chunk-5HYL624Q.mjs":[9156,"75c8dd626be1335e27e9ea8b1df706d683bc5259d635afbe8561196c7e3c4ffb"],"/scripts/rebuild/bundles/chunk-5IUECQV4.mjs":[4305,"e410f204018db2eedd67cbc1511b504154477fd8f9ee64938d222f69fa81bc7c"],"/scripts/rebuild/bundles/chunk-5LQ4QZAE.mjs":[269,"815f6771971bacea82543932dcd30a19b505d59a6bc5922ab6c884f6292cf145"],"/scripts/rebuild/bundles/chunk-5MTQ3XNK.mjs":[4702,"7b50e60f7d55c47df949a0f9b5021600e52a66ffde96b71d174cf9b3adc01bb8"],"/scripts/rebuild/bundles/chunk-5NLGZDRM.mjs":[5934,"6312435027ca9af59c2d7d5d1980511722287a2a40d22a6edf2fa49d9e053ea3"],"/scripts/rebuild/bundles/chunk-5QBLKP4Y.mjs":[3965,"dbd4a531ac4735672b609270507c1e9d5302f01b1e48b63548e2791ef8577e70"],"/scripts/rebuild/bundles/chunk-6AGE2634.mjs":[13437,"af9b738277172f86186cfc9eb9b610fdfaa7c01e1032a8b282ad82054a2f6d27"],"/scripts/rebuild/bundles/chunk-6BHIAYDN.mjs":[3710,"fa8fe0dd0d8086b830fde516fb49d077b41bbb5f04dd13e842b769227b026663"],"/scripts/rebuild/bundles/chunk-6QGUUQUO.mjs":[5417,"280937a690b5816adb9838d046336ed501ce0731a5fbc0e59f8eb2ab6308f7df"],"/scripts/rebuild/bundles/chunk-73H6JEKQ.mjs":[430,"c055a426e661091c80fa52f78fc9db39065e60424a4cb4831b88764b8ab5960c"],"/scripts/rebuild/bundles/chunk-7CXQSLWY.mjs":[63669,"4eba4ef5e341c325a73ebd3755a2d2dbd05803e20777e6df8aab409c8c590045"],"/scripts/rebuild/bundles/chunk-7DQH7P3T.mjs":[15342,"41e11c8f84100dfa1f72ef55101df3eb3e685ea7cef93475c1bdbda2defd952a"],"/scripts/rebuild/bundles/chunk-7VJLXGGL.mjs":[2714,"7fe8a7579e764593e5cece710a98e9ccbae0ffc70b08812009bc87d1bba82c0c"],"/scripts/rebuild/bundles/chunk-7X7BJUAN.mjs":[12693,"e1f2c5cf8ffce0f16d948c0575833ad1315fe30dc2f13386c83df94cd10ed4f7"],"/scripts/rebuild/bundles/chunk-A32GDYXD.mjs":[1133,"b0f114986115fee3e6ba2dcc08a736c331546e4b27d291bf415bd83eadd27950"],"/scripts/rebuild/bundles/chunk-A7CAEFFQ.mjs":[1894,"a9d6e89509e998324a378429af41babf7184c9bb1c6d794835457c678777899e"],"/scripts/rebuild/bundles/chunk-AAU5DWCI.mjs":[8348,"5fa0ab01f751240c5cfb1444ef62d83a4653ad6c12d3f91561378226f0c6ff6d"],"/scripts/rebuild/bundles/chunk-ARMGJM6J.mjs":[3632,"54fba198ff6a6de2e5175e00e2f2507b288136f0d03df6b1f56c78e67d7132eb"],"/scripts/rebuild/bundles/chunk-BECF6WVD.mjs":[1788,"e518aceae7fd6185d2f949cfbff2c7ca33207c56bfebdcbbf989a7a7875190c4"],"/scripts/rebuild/bundles/chunk-BIPRVBZI.mjs":[226,"600357040d3e40292bdd69bdbedc4b804808a912ff60437d23a2d31e33978f51"],"/scripts/rebuild/bundles/chunk-BIUYFYJD.mjs":[166,"3cb5f6492cb523567cd5fc9975dfbe4e23a4d69409d9956816ebdd1def569279"],"/scripts/rebuild/bundles/chunk-BJYKL7TX.mjs":[156,"e6cd56628a0742b03ab04de3d5c18b09d1d8cba82dcf0bc7a89638470030bc76"],"/scripts/rebuild/bundles/chunk-BK243OUF.mjs":[18635,"f70dba94ec72802703fbed3e716e239605bb208ffa7e291c10f291e1dceae2c8"],"/scripts/rebuild/bundles/chunk-BZ3MGPCT.mjs":[22830,"db4e6759209d8fc10982bf3a92a742c4336d156a222ad6e546c038acd44b3b91"],"/scripts/rebuild/bundles/chunk-C23CPNOL.mjs":[1735,"9beb2c1b5078b68d3e9ce30860178c28a888f38ac20eecf5e243e1b337e55545"],"/scripts/rebuild/bundles/chunk-CED2DJFU.mjs":[581,"d2132fb10f4ded33568df2730eb895fed733f99c5bde327c6d99b4cad24a7ef1"],"/scripts/rebuild/bundles/chunk-CKLV5YSC.mjs":[13996,"615a8d8d49c5a0269faa61242f1bed189ab608698b6e54eeff10d05dfc65fb56"],"/scripts/rebuild/bundles/chunk-CTFZ324F.mjs":[4264,"1f987086592d729b11cdfbe7027abd7496417817d0f16b2463a176bdc2fa522a"],"/scripts/rebuild/bundles/chunk-CU4YQWOL.mjs":[1493,"b6979a35d4392e533640d3583b0950699448191283c70bb0b8173800033fa574"],"/scripts/rebuild/bundles/chunk-D4J5ZFVN.mjs":[5241,"53d842441a86eb7becb15db4d91d8923e4dceb532b818af34115e74fb6fe5033"],"/scripts/rebuild/bundles/chunk-DKAXHIAN.mjs":[1423,"cd8ec8dc09e87baba194dca73904fe97d1a3aef65833fd549a31487b5f9a4a20"],"/scripts/rebuild/bundles/chunk-DO3FA7E6.mjs":[23208,"b49c0f1d8d177e48a4b609f858a02088fe9e1cc1606dcef9ebff4f95f5bbabb8"],"/scripts/rebuild/bundles/chunk-DTK2W3NG.mjs":[36460,"e859d5ae28127adec78874aa8cd288107b493d266cbc0197bb99fa9ee556d982"],"/scripts/rebuild/bundles/chunk-E5L4J7PD.mjs":[10330,"62e604f84b63a610e899a0a39d4455497e97326c1a852bb3b6af4934aed1e190"],"/scripts/rebuild/bundles/chunk-EDGSROIH.mjs":[1484,"0fbfe6440316665f5ffc3fc6d565d59285e34a3c2b3386a9dce39a3e8ef77600"],"/scripts/rebuild/bundles/chunk-EN7LXCRJ.mjs":[1384,"5fb443098dafcc8ac4259e18758395710c1b0e056a438a315036450292f2b20a"],"/scripts/rebuild/bundles/chunk-ESHWOALW.mjs":[337,"b40197c065b9967cf9a8b700968c0d000a72e01524f8bb07b9d558e39b292d19"],"/scripts/rebuild/bundles/chunk-EYHTANFQ.mjs":[10426,"8e5d7f6ed87d180a946f317fddeb7bf551e691e59211bc35461dd06a64fb7f95"],"/scripts/rebuild/bundles/chunk-EYLGCI5R.mjs":[681,"a35b21df3c7531fe195be1ae977377aa2ed53e45509b50ba6bc0ea66b47b13f5"],"/scripts/rebuild/bundles/chunk-F3MDJYU6.mjs":[495,"35f7d9d070413bb5f2adecec4d3ddad517fce06d10fff93720ad679140c7d52d"],"/scripts/rebuild/bundles/chunk-FCNJMGOD.mjs":[206,"68ab8ad4887810a1219c19d16997858de956629a28183731e7f0145474f24310"],"/scripts/rebuild/bundles/chunk-FD46IUYA.mjs":[403,"f52d810cb6c91933eb3585c43fd4c9d5686f2e88e42506e6d2c7426e0bdfdf96"],"/scripts/rebuild/bundles/chunk-FIJG7VXF.mjs":[208045,"1ded2a7f5471382a1676f8d5ed9a4f0c9f55cc49838808224c97edef3cc1a517"],"/scripts/rebuild/bundles/chunk-FNO57MNS.mjs":[1031,"1aa5b2937c4daa6d793152aa24c2866a1a6e08cd05fd2adb7627be622ad67a21"],"/scripts/rebuild/bundles/chunk-FWPL5QEB.mjs":[4820,"23b53c59fed7e3ea03b44dbc47ed92d55faa841c1910dd453bbb6a16d82c50aa"],"/scripts/rebuild/bundles/chunk-FYRD75KD.mjs":[96945,"5ae88a09e972e15e4af5e0dc4e4777c6aaf9892ad591b60d65bab29656181413"],"/scripts/rebuild/bundles/chunk-GEXOYH6W.mjs":[25932,"cec5d22ad3d171d9e5727b50a846017948bbe95290adc7ca1010643f14596d2d"],"/scripts/rebuild/bundles/chunk-GIFNFJUQ.mjs":[6603,"1ef37c38be633116624d426010cf1a4e360caa253350f65e24894a96ad5a6f7c"],"/scripts/rebuild/bundles/chunk-GJ6C7PRI.mjs":[1549,"57febc07fa4b569cc42a23cc02fb43bb24337e5293bbe6e98222cfc0bd4dfa42"],"/scripts/rebuild/bundles/chunk-GJNNE2C2.mjs":[22307,"b72db649f9265f190b6e87b7be61f77ca741878982b8ea0a226ce4523bc06be5"],"/scripts/rebuild/bundles/chunk-GNARXCI2.mjs":[2858,"673688ad69fc89141f0f985534e11f214fea2307cd957e058ca7d64c20209a56"],"/scripts/rebuild/bundles/chunk-GTSJ3IDH.mjs":[1393,"ec9ed463bfb5d01b0fe59f69dab1a5579293bf85673aa4d0fde5113484792c0d"],"/scripts/rebuild/bundles/chunk-GWYOMYXT.mjs":[830,"4ed9b4765e85949b6793dada5b590e7c3603c6dc9f06940a70a9543ecaae1767"],"/scripts/rebuild/bundles/chunk-H6YJCS7M.mjs":[876,"5f68e04058f2fbbf6b5c5a3e41b39a66250f7d272d1a1de9bbe6643756313c08"],"/scripts/rebuild/bundles/chunk-HBOCPPM3.mjs":[816332,"6fe89b025adb7317e16ae6e8ac75b49fd2171095c4a9f87f6df324b8e969974e"],"/scripts/rebuild/bundles/chunk-HSGBZAIG.mjs":[2795,"b8767c2386013d8f5642075925f2ee0f9c86a7dd244a958514167f5f21cbb671"],"/scripts/rebuild/bundles/chunk-HTF4V4YY.mjs":[5328,"c45c180a9471f99388d90c3528e29d2502a6af13f00b5adfb3af81ff01dd42d7"],"/scripts/rebuild/bundles/chunk-HZTGPWFD.mjs":[639,"05e669c40ab3c1377cf89a76d13eb604492b1992196d128c0a1c5bdd851598ba"],"/scripts/rebuild/bundles/chunk-I52BRJG5.mjs":[111843,"9fc0baaa70319fe39129a0a4f64a155ff6ee63ab9ebe9bd46770bd4b31f5b8aa"],"/scripts/rebuild/bundles/chunk-ILWV5IST.mjs":[4440,"0680d47bbfb5ed2e9ddfa5dd24af492a28aa090aab6ddbbaed96f3f55ecfa9fb"],"/scripts/rebuild/bundles/chunk-INRK4HK7.mjs":[29393,"7572267146cb080e178a3f0e7fdafcb515d00727fcc0facc0101170d34bff116"],"/scripts/rebuild/bundles/chunk-IQQ7VD5D.mjs":[10813,"27b46e73fa91f8f3daa829575c5654da5e4f77aa879b99e6b3c49965cf7b9a38"],"/scripts/rebuild/bundles/chunk-IVAF2DAN.mjs":[6512,"95ff34d6b650bd294b101ab3822c03f8c03e31c538277016aeb838ab1ff59218"],"/scripts/rebuild/bundles/chunk-JAF7TMG7.mjs":[1589,"423c3026e83dd6cb72dc4d0eff6483eae24eae19675f88d379f48481135813fe"],"/scripts/rebuild/bundles/chunk-JB6I6Q56.mjs":[8543,"6ab62eeb576d1536def01a59d7e94aa45070222bbce8de43c97ce9d975bfc5b2"],"/scripts/rebuild/bundles/chunk-JI4MTKSF.mjs":[458,"423fe175865b99b984a4f4c8621922d9989d271b22421e91586467b37689a358"],"/scripts/rebuild/bundles/chunk-JK3CQEGX.mjs":[1590,"04540bdc007135f2699c11e9d6a0b2a5a67e64a42cdf70aa266c955d25a0c6ac"],"/scripts/rebuild/bundles/chunk-JK4WYK6W.mjs":[2428,"432a8a98cd318b3d21a75d17fbd3ecc4bb6af6d15c81da20269c2d255426d6c5"],"/scripts/rebuild/bundles/chunk-JLM4LFT2.mjs":[3526,"183f86716dee41c07ec9b12edab3a6c4e22f5da299301e8b85869bf896b50791"],"/scripts/rebuild/bundles/chunk-JPE4GKU4.mjs":[11927,"77ca1b5836457ec349b745958f4a47b6a45fa132968789f2dfc8584431de911c"],"/scripts/rebuild/bundles/chunk-JUGZ67YT.mjs":[12471,"fb4496839bda7fda12356d4682bb388a39df70fa9039014d2778f917ea6027ca"],"/scripts/rebuild/bundles/chunk-JX2DE64R.mjs":[14750,"367957791ebd987edd54f27e53154a9460e702bf7c58a06288fbf41b2d73c078"],"/scripts/rebuild/bundles/chunk-JZQOM6OS.mjs":[5885,"13e0efd9a078442b59b9631534b34f084c02662d68caf1ca6ad077ad930471a7"],"/scripts/rebuild/bundles/chunk-KHKPIKBB.mjs":[88296,"4cfc1212a675638bc7628095f1dcd16887e639954a925a44cf84e6a1e1b8f10e"],"/scripts/rebuild/bundles/chunk-KIAR7QKE.mjs":[10201,"0f0588255cae598d8ffad629e7cc2406b6aa68bc4da6e7bf19644fc12c131bfb"],"/scripts/rebuild/bundles/chunk-KK2QHTL2.mjs":[6679,"ab352e60d0a9ea86e46939f9343336dfc11e287ea4eb6ec10031467bcec0a3f3"],"/scripts/rebuild/bundles/chunk-KKAJHAQI.mjs":[6985,"41752a46e6d02ec71a3cdcd7c15141832be741447194c0b5a8ce2e2feeff4472"],"/scripts/rebuild/bundles/chunk-KVEFZSYA.mjs":[2411,"76c59d64211a66625b8d747baf80d8659e8f98b1c981ea0402665b3062cca620"],"/scripts/rebuild/bundles/chunk-KW72EKDN.mjs":[1899,"bd4aa3ab6b19768237af31f57053660e33fb6f65a6ff09a2d6ae898936a21b80"],"/scripts/rebuild/bundles/chunk-L3LCGFBY.mjs":[7368,"e119fc9248f7201cf0cd9cd0c0a8d77d49f4575e95f3c454c399ef0eba2af4eb"],"/scripts/rebuild/bundles/chunk-LAS7TV6H.mjs":[2641,"416b0eb3371f22b31f6f0538c6eaaa38287e75e4bb4eaee7c44b223319bed14c"],"/scripts/rebuild/bundles/chunk-LCVTI5UP.mjs":[15555,"3c3705ab90c9fd4d08c7d45bfccf8baffb2512bc10890ee389eec58ede6b9923"],"/scripts/rebuild/bundles/chunk-LIC4LOKW.mjs":[8281,"df8bf6c6f7373de4145b317ff4f5f7ad004ad1ff97facaf9e408b41bbf25e524"],"/scripts/rebuild/bundles/chunk-LIJZK3HB.mjs":[25051,"bf7ca1278e6825aefa1d399da3ecb83c4eb1b528fe18259522ab5ee639fcd71a"],"/scripts/rebuild/bundles/chunk-LLVWCEKN.mjs":[2128,"59f343192ebef6c10b7ca056314e41077308cc9c6c7e1f2fedd6d404969cc532"],"/scripts/rebuild/bundles/chunk-LUR4KWYL.mjs":[10955,"53a024c129ab1a6b66221d1a10886ca5842aeebdade30cd4a2cf8358d6a79456"],"/scripts/rebuild/bundles/chunk-LW7WLY4V.mjs":[339,"37261910e2c24364a2bd194d105df48f3acc1d462354579e8d72b98360a45b41"],"/scripts/rebuild/bundles/chunk-M5C4DD45.mjs":[1029,"cddc0af0fb5c9fe89c3958c43b59424dc08a38b6ea126e2a63b0c4dd8b859b6f"],"/scripts/rebuild/bundles/chunk-M5CKTGXF.mjs":[3719,"1484ef9e1782de754e6e72f47300de5402319f36bf3fd0617a479aa21a926341"],"/scripts/rebuild/bundles/chunk-M7E6O4SN.mjs":[4255,"016d5a8e6cde9db30c700d44a8603b9da2d3beb2d6028d9e3085f4562b69ac80"],"/scripts/rebuild/bundles/chunk-MCKDAACO.mjs":[47583,"745f7dabdff0316c78ecb2b10ebb83a600956b9cf3dcea9207065b9ce8d3619b"],"/scripts/rebuild/bundles/chunk-MEM6Q2FH.mjs":[3820,"5f914c3bf2029ffd3a1791ac1261c200f5284884eb0a1bdd17b82034f6f71fe2"],"/scripts/rebuild/bundles/chunk-MNGVDS3M.mjs":[11938,"ffe32f1964e9d58512eed32d8da5915639e515a91787609d312746bfa5c8c8c3"],"/scripts/rebuild/bundles/chunk-MSH7ISXE.mjs":[406855,"bcd2ecba77b3753fde733e96ec61fe780c9b27a356624c221a951b8d6eb7021c"],"/scripts/rebuild/bundles/chunk-MT2EE3G4.mjs":[6416,"5af406e85f9f0bbf5543f001b7d8807dd707e2753bfc1401754dc89eb3e32247"],"/scripts/rebuild/bundles/chunk-MTWIQFON.mjs":[2835,"980c19c27e36c49dd926807bdf34784cfd24c0e0cd183cc9d6e2414c5e55c228"],"/scripts/rebuild/bundles/chunk-MU6HWCKR.mjs":[10974,"9152e266f0a0913f3e8b0d90c04e7e901c23dee135835e9610914413fd4b83e9"],"/scripts/rebuild/bundles/chunk-MWI5MXPT.mjs":[43104,"4a7cca3e6540aabfd322680e7638c4935c6ae786fc363cc9c2bdf4d8856dc646"],"/scripts/rebuild/bundles/chunk-MXX7AOCH.mjs":[21997,"d1266defd3c5d7c4a62c893b95b8972e35696adaac27ac54cbd6f4faf2191bfc"],"/scripts/rebuild/bundles/chunk-MYNOH657.mjs":[11578,"841eaf54b218c39956cd42de5475653d4dcb04453216104cf60a802ab2e294be"],"/scripts/rebuild/bundles/chunk-N3UIS4EG.mjs":[7413,"5603fffb42465112b6c42b7e3d69f15a39dbb7cf7408ab4a06e586e033acf621"],"/scripts/rebuild/bundles/chunk-N4CJ4GWW.mjs":[2183,"24c59cf18fbb35dc4ea677571dba2550d40b820978e297210bc9676f02d9a9fb"],"/scripts/rebuild/bundles/chunk-NDCJHXGF.mjs":[14813,"f52d1a03c0ddf6b8dde43d6f95b40236d31fa155f5119de3c76ae5ecd06c0ad5"],"/scripts/rebuild/bundles/chunk-NEFRMOOT.mjs":[3831,"f08602bd2a225cc7bf2fb6637b801347bfda3873ddaf075c53c11795a09459f1"],"/scripts/rebuild/bundles/chunk-NFJEDPKY.mjs":[28341,"5048095fa7c87da49103bac47dabb6b6f490fce4429e1d7649c514586708930c"],"/scripts/rebuild/bundles/chunk-NI3GFPBW.mjs":[6706,"96cf89f9aeca8db7b3c20bf558a79878807f58d57d9071cc07f7ec5d19bd58ca"],"/scripts/rebuild/bundles/chunk-NKPVGIN7.mjs":[762,"ef032900bd2414d386b4369ceb5c59f8a3b8113e40e63c2173369cacd8a14afc"],"/scripts/rebuild/bundles/chunk-NL3ARA4C.mjs":[5520,"a652a6d77202288884b3bf2e899ae5a65ae10dfffd473c00bf6d6143e97e6f39"],"/scripts/rebuild/bundles/chunk-NLG6UZJL.mjs":[2217,"83abd5e6ce494b041bd8cf26d241a8e0fd4de4f6d60866f4d52f60c1400ea645"],"/scripts/rebuild/bundles/chunk-NQBZIX3N.mjs":[126690,"80a8b5e3ed1b87588ab16c4c6c6f74ca14a68b0fbd9d124b5a5df2105e6e8be4"],"/scripts/rebuild/bundles/chunk-NR4OF5AC.mjs":[2961,"2f4e43c6db6b0c51114361cc7d790f4143b51b583ba73d1eef1911f15906a411"],"/scripts/rebuild/bundles/chunk-NW7Z443L.mjs":[6005,"fb0afc0c7a3d13511e924e7d490710f05d9b2307d35e037b58e79840902193d6"],"/scripts/rebuild/bundles/chunk-O67566HO.mjs":[5403,"750e2483fcb54b0189585e24e7acd342412f77e3e50e25f96511c595dd1af449"],"/scripts/rebuild/bundles/chunk-OBZTMR6I.mjs":[1120,"36043c1ebdcaf2da0c439dadadeb521a175cf498c970c37ff23f6098f8c222c0"],"/scripts/rebuild/bundles/chunk-OCZA2FCJ.mjs":[685,"648ec0dce831f6ca4187e1fc51cbb9e8ed8db862b191fcc9918e14bf24dd502d"],"/scripts/rebuild/bundles/chunk-OGZFJJOE.mjs":[291,"74a88a81522044371e9892409ef332ed538470033fbebcf1bd36949d23272af6"],"/scripts/rebuild/bundles/chunk-OHHZ437R.mjs":[22670,"42948df3a8c98f53cce49b00d9e72e4673c60767b35c842fffec94c74ea7a151"],"/scripts/rebuild/bundles/chunk-OMF7A7SR.mjs":[5368,"4f4fb19f16f24bfdc67fe4d5c42a23f9a57e0951a3f3b0a45a1fb497567de99a"],"/scripts/rebuild/bundles/chunk-OP5FHSVW.mjs":[29067,"2405cbd5aeccd8d9f4812c72ecf40a071a7a7524976d9a8f7b2b1aac70f79949"],"/scripts/rebuild/bundles/chunk-OXRTWNS5.mjs":[2385,"e481086a021c63203a12c904030f2eb440bb104e98642dde3d8cc380be8268b4"],"/scripts/rebuild/bundles/chunk-P7DLAKG2.mjs":[6709,"ab01e6a568b06f30e172e5e18fec9749a3ab1d023eb88809f8572ab4699cdbed"],"/scripts/rebuild/bundles/chunk-P7HWMOT2.mjs":[740,"4d6403cb195d952f9ae4c62597ddd4d261f377ab22d2e80e9c6c9d6f27a8db10"],"/scripts/rebuild/bundles/chunk-PMZCQIPG.mjs":[13948,"e64523ce0899126399273fdb467e0f65b8dc2b4105d79b04e6eb7c1ba2812f76"],"/scripts/rebuild/bundles/chunk-PP7H2GZ7.mjs":[1840,"e0c296adc3c91b8753d3df51211cca60efb0080b4418769bd6051a4903684c0f"],"/scripts/rebuild/bundles/chunk-PPJQBNAU.mjs":[4354,"e14cd1e362633503621055d4aeb0559cfcc50f485e4c22a0bea9ff3cc67bf18d"],"/scripts/rebuild/bundles/chunk-PUIIMFUP.mjs":[4811,"df6faf49bd4b4bf3cb1020c5d6170597e7f3f9e0793ef1385c308ccd8782eb87"],"/scripts/rebuild/bundles/chunk-Q3BJDTM5.mjs":[3356,"ccc546464207dfbd4e8334232a19e8ed5bb8679933271e950da4902ae4b70569"],"/scripts/rebuild/bundles/chunk-QAHNKGDL.mjs":[69231,"418c73a54e6960efad8bba274163a11750370df9e3fc2ea0f115ef3afa7fd316"],"/scripts/rebuild/bundles/chunk-QBJIFGX4.mjs":[8788,"e9303e9d2d6922249745699ded1bd13030b6a656dcffec43a628faef39ce1c28"],"/scripts/rebuild/bundles/chunk-QI543YGP.mjs":[1807,"350f6e6e171791b8c90398c3202bc9ce1d827e268f303ddf22f37b8b5d56ac5d"],"/scripts/rebuild/bundles/chunk-QIZPAIIJ.mjs":[7710,"ad4e4bd80a72ef0e101587aa03ca12e8386609bf3349f8e4a01f8568cadadd31"],"/scripts/rebuild/bundles/chunk-QUYDEHFA.mjs":[2078,"5c1f8491443da466f191bffc4d455fb741f520f4799baf6e21e48822e2343167"],"/scripts/rebuild/bundles/chunk-R26VUKUH.mjs":[63,"e86e274e8b8f05bb1d016e926dac83b0cd4a454c5afb7368a1540a275a396cd6"],"/scripts/rebuild/bundles/chunk-R4GG3D66.mjs":[11789,"3a144cd31f220a53778e5d51e13e2e274c112ba8e40422f58db36ece69e2a055"],"/scripts/rebuild/bundles/chunk-RBKZSOSP.mjs":[35912,"da6e21751a8a7e4eef8573b6c7d9a35a72a955b20695cedc87360e8994889d5f"],"/scripts/rebuild/bundles/chunk-RD6VMQ62.mjs":[2647,"7e78f98c388c6fcd7fe1cb7eb52ce2f1965e9a7873ccc7cf66cd6a3800497f03"],"/scripts/rebuild/bundles/chunk-RGMA3UOF.mjs":[15607,"263ec886809f0ae82bea8ff34fdf9e8de6d2c5f2bce08c86e07e446a2d85eeb9"],"/scripts/rebuild/bundles/chunk-RGWJL6CX.mjs":[1308,"3097ab0736f2ec6426f258d6aadb3b5bf559a298b99b35cb3370b74b453d9f6e"],"/scripts/rebuild/bundles/chunk-RHYMVXWI.mjs":[3567,"b6460e9bc4a3a0697b3d74cb12412d1770c22eea6b9e5c2a1f72fbdb6789c2aa"],"/scripts/rebuild/bundles/chunk-RIRZTUWS.mjs":[11056,"c460146626f5d3a759f936af61acae8c1825af755465b652b46830f1121ac19b"],"/scripts/rebuild/bundles/chunk-RON6BTRN.mjs":[84716,"ae1adccf03c12d6afdd6d4332e66e3b34efd949022ed7a00d582ce6453649f17"],"/scripts/rebuild/bundles/chunk-RP2TT44I.mjs":[4415,"8236594b4361a1310a325bee95be833ffb81b23d24c686229dc4c2804d8e7e21"],"/scripts/rebuild/bundles/chunk-RQ6R2PAC.mjs":[6161,"10a28210eb48d411ab427a1f26607bb56cd1cae556647481209b7ee8133a637e"],"/scripts/rebuild/bundles/chunk-RR3H5DDT.mjs":[23457,"c4067eb2455f2c538645afb3bf51bf3668726db47fe7a0422d5bcf2002f936c6"],"/scripts/rebuild/bundles/chunk-RVN5ZDHF.mjs":[7767,"c0b7f21a4c9b70821c9db6b4f4b0ca771a5332a971de86997bdd51f563534a70"],"/scripts/rebuild/bundles/chunk-RYPLHEIL.mjs":[9516,"609752acda042e19a5fe5cda029788e7fc409be8ba1ba82d286cf445a3ef0dc9"],"/scripts/rebuild/bundles/chunk-S5DMNQUW.mjs":[2294,"715baa857a8c2a36cd0982d61d1ef830c5fcbdb8a5367c091b385c8669a477cb"],"/scripts/rebuild/bundles/chunk-SCKHQ3E4.mjs":[33869,"71d8e9e7917daaa77c3a886de456a833318264abb20228abfe86a21783b55ea4"],"/scripts/rebuild/bundles/chunk-SG7473ZW.mjs":[35596,"7684a8800ef6a0fddd11c90ed82ce593c1e4f7d521af0008652d06b78a312ca0"],"/scripts/rebuild/bundles/chunk-SHR2NA4S.mjs":[2522,"0c890e9c060f0611db1bad02aba64445f415cc77606f4a2b7afb1f298d7497be"],"/scripts/rebuild/bundles/chunk-SITVGKD2.mjs":[4139,"9f279f56abfe5f7eb4e57da97c1a6e2d72628437d081569883ba9c0f21282780"],"/scripts/rebuild/bundles/chunk-SQNV4IXC.mjs":[3078,"447910382959790121eb1a855d59eaef985b43db746977db1f1c6e9301f26818"],"/scripts/rebuild/bundles/chunk-SSBZOUHP.mjs":[17359,"5bb6b8157c4ff970f5aa422bffc4da2de3c0dbeeec0469e09a0c811ba6a7e78d"],"/scripts/rebuild/bundles/chunk-SZ2QBWHV.mjs":[558,"452fb1c49a5769cad9286e019fe4926e4b964154826c32e504412a16f576d1a2"],"/scripts/rebuild/bundles/chunk-SZE7QU5Z.mjs":[274442,"c0058d19649ce05990aa5b527d9cd2b8cb278e356ff91ddb812fb9117e0139c0"],"/scripts/rebuild/bundles/chunk-T25FEKQL.mjs":[20114,"d79120e6cbd3ef97e001d6150562d48af313f25f6d4069d645c9422c3d7535a6"],"/scripts/rebuild/bundles/chunk-T7VDWEFL.mjs":[6075,"24182a3b7890ee64df42621f23b4735f21f4d136bdaa04c0f3b7b19dde3cec08"],"/scripts/rebuild/bundles/chunk-TCCFXVTU.mjs":[9618,"9f96fda9958858ba9eaf99ddf7d42ad480b26f630ad2919688a61c71b575a4b3"],"/scripts/rebuild/bundles/chunk-TEQPPTX2.mjs":[791,"3d9e9a2eb148f7c8817af1cadb8d0e86bf20142d41974e06b85a618af0a55260"],"/scripts/rebuild/bundles/chunk-TIEAIVB3.mjs":[1212,"e0f4078dcb6d30b75f3ef44b75a9284dcc274af99d3ddfd94cf33be648000af0"],"/scripts/rebuild/bundles/chunk-TLCDOMUZ.mjs":[4764,"14530c6c76da778383ba52d24d93efd2891924d9a5947a7a85fe632a9314d354"],"/scripts/rebuild/bundles/chunk-TRDUY3AS.mjs":[5752,"a69ea910d41e895597814f7a8403f1967217c1c3eb4a932dea342e9b88967927"],"/scripts/rebuild/bundles/chunk-TX4AW2SD.mjs":[309,"336b700378fff5eeb866d373b765d3233b4893616e84de3a1bf5a1150b8c3b42"],"/scripts/rebuild/bundles/chunk-UBV54RMU.mjs":[263,"254ae359fadeb767c7ed1a0011f18f761fdb9273bea1964798834106235c2e30"],"/scripts/rebuild/bundles/chunk-UDGZXWZZ.mjs":[53282,"7926c2a73d73f7954aa2e0aa83b371ef1dd6220ad96aa53bdb4d336e7a9a3d1c"],"/scripts/rebuild/bundles/chunk-UFLQ3ZPK.mjs":[18448,"ca899f190f9747dd76899c742057d73367e8523218a351fb587c55a39290edd2"],"/scripts/rebuild/bundles/chunk-UFNMPQCO.mjs":[9633,"faf142430831eaa9a6b480e91e8fd3c9604e6907f2a61fb5bdd1e76a0028e714"],"/scripts/rebuild/bundles/chunk-UGHITM2V.mjs":[1899,"f897ad103aa51e46711f5276ba52f1cf7d79097f232f1592197adabb18eeaf5b"],"/scripts/rebuild/bundles/chunk-UM53OPMY.mjs":[1193,"492d51634bba52ac37e2755e671eade6913d8b108f10e917009e731b5e3ede5a"],"/scripts/rebuild/bundles/chunk-UW5TVST5.mjs":[1601,"d0b6816f06c1a16e3d876a52ff974997892f2d25954d5a80cc2c3438e6e76868"],"/scripts/rebuild/bundles/chunk-UWBBB47J.mjs":[4766,"54d01a4bf5638a7ed9812749192c7d40826e911f26bc4108bdab58c5a09a878a"],"/scripts/rebuild/bundles/chunk-V4EZFQN6.mjs":[521,"434c87aa23d4f0b4a6046021294a146f624c43a954e39e03f129a386d44cd27d"],"/scripts/rebuild/bundles/chunk-VPCVPALJ.mjs":[808,"cb1ea5ce2db40afbfd09b74ed46d78992005979b14a136a1444ba4096f1acdec"],"/scripts/rebuild/bundles/chunk-VUHDOUPH.mjs":[9269,"6c9a586fd67f71448d98089d0d97164d6c92e93989ee7450c080ab6954763603"],"/scripts/rebuild/bundles/chunk-VXZPIPZ7.mjs":[1299,"b244827dd32bf6ec899bcdf70d845ec88bb678e606a8a00b46db55d195771e5c"],"/scripts/rebuild/bundles/chunk-W5BMKDAT.mjs":[9498,"185ed95f76360e2180d4da516a4672b7c5efefdda7a29f4578c87ada99dab98a"],"/scripts/rebuild/bundles/chunk-W6E37NZI.mjs":[16146,"62b387c62047fc5e34e8dfa4de44befff9bbf08a194f139d990c68c200c7060e"],"/scripts/rebuild/bundles/chunk-W7FX4OQM.mjs":[2559,"6f340f3e4d0feabaf37845cfebef34d0d8b4bf9ce36675ce18e0ebe425032f35"],"/scripts/rebuild/bundles/chunk-WCIELWKI.mjs":[581,"4e621768add9bdcb9df3e8b3bb216cdd440914c50f2406f4f1b913ad64630e92"],"/scripts/rebuild/bundles/chunk-WF3C4B4K.mjs":[786,"c3721989ab3a167deccedec3c39579377876636d0656d907e417ef0fa8bbee7d"],"/scripts/rebuild/bundles/chunk-WIGNQ7L7.mjs":[550,"48d18c2a713fc768f3aa0e83aa7a90daa2ec16ec1d8dec655f3c73aa0b44e69d"],"/scripts/rebuild/bundles/chunk-WJJRU73J.mjs":[242,"69d2a0c88eb07398209740827570f4381d468daf4fbb10ceee814ce0f6de38be"],"/scripts/rebuild/bundles/chunk-XHAEYZFL.mjs":[228868,"ea4939cc35b08803d6e28788f69cd5da702771b27a385f3f99c6d1a3b8565478"],"/scripts/rebuild/bundles/chunk-XJUCRVYH.mjs":[4697,"e753d7e1d102745f1ca4c23614facef1046315f19cb58b44f3ce04060620d320"],"/scripts/rebuild/bundles/chunk-XNLQ5OPV.mjs":[23502,"29c49e7b16168cab954c69f0dff0a419ada66044b67d9e44fbf949bf4513c482"],"/scripts/rebuild/bundles/chunk-XP3HJSK2.mjs":[1958,"96591f9e321f1bdddc4ac1b520c1fb99569500cd43df9fe749af7fc3828c8ab5"],"/scripts/rebuild/bundles/chunk-XPA4G7RP.mjs":[4491,"e149c74e08d90f3e1193d4828bfd56a9f21c0c8dbcaaaa6d4002eed0bec3daa8"],"/scripts/rebuild/bundles/chunk-XRIN7J24.mjs":[1074,"e7bc23a0d8859ecad2e7c05065169766f0615aed0163e14fff313b90dd11a5ca"],"/scripts/rebuild/bundles/chunk-YF2IUZ3M.mjs":[1057,"39c85284224fac50994a63ccdb6abbef1933eb0c200c5391ee8db5104d1d221c"],"/scripts/rebuild/bundles/chunk-YJGQMMJD.mjs":[9097,"7427ea66fc8070e2cdd9d120e896f64bf7762fee921728a69361f453c049fae0"],"/scripts/rebuild/bundles/chunk-YN7I4JO4.mjs":[3727,"b05b95da56d0eedabda18a2bd84f72854e04fe5f2aff6cfe7c755b12bfd69c7b"],"/scripts/rebuild/bundles/chunk-YS7QEFI7.mjs":[50070,"2b5feb558d24a34cebfbd905e2bcda8ae32cffdc60f8d359e43f0f92468be6d7"],"/scripts/rebuild/bundles/chunk-YXKJORV7.mjs":[8061,"4aaa0a87c75f09fdb3eba154fbe5525e94135954e7a927e0a74a9a5f27d6ae34"],"/scripts/rebuild/bundles/chunk-Z4TP2RUL.mjs":[631,"74b47e2a64c0f22f28ad9a40b357eb5ef039a7021df522b00bfdc9ce2172878e"],"/scripts/rebuild/bundles/chunk-ZCL4LTU4.mjs":[131012,"91e2e1092ed234949096ba391a1628ed5365ed8ee3f7367988fed6257a3846e8"],"/scripts/rebuild/bundles/chunk-ZI4JP55Y.mjs":[4240,"1b6188b39bd30a239f1c06e9d020d65ae706cc5d0d8eb445c6384157d3e743a9"],"/scripts/rebuild/bundles/chunk-ZIGFXVLX.mjs":[7477,"d9261ec5e4890cb0aa786edf29423fe3caa79858453707bd9ad1810ca40e6663"],"/scripts/rebuild/bundles/chunk-ZM5HSXQY.mjs":[171,"ed747528a35092be3497b381397fb86e2caec5bf18e9071ed87dfb9250ec8805"],"/scripts/rebuild/bundles/chunk-ZO5FQZU3.mjs":[18106,"03bc2bfe2cf13df89fee41d758d90c2583669a35957c03037721c50398c72511"],"/scripts/rebuild/bundles/chunk-ZOAMF7FH.mjs":[21604,"a0a0c29dd2fa5f85dc4407e4ab54e0eed2e1eecbb296180ed6dc470746a665f2"],"/scripts/rebuild/bundles/chunk-ZR2W7GYA.mjs":[5035,"9f702df8ad2fdc3b0e605cf2c72fc2a1602773775b5dd3f4ee2dc200f2efcc17"],"/scripts/rebuild/bundles/chunk-ZUXFN4I5.mjs":[31391,"8dddd1674e4eb0c9bf7916d70335b4bf17689f4ed4d7ddf5e9c34fd37c0dd365"],"/scripts/rebuild/bundles/chunk-ZYGP2XEL.mjs":[2800,"ce4e17a222106723dc118b9f81bd6a5f8857a66d3f5ea0e54b9b84d697e6bed1"],"/scripts/rebuild/bundles/chunk-ZZPTXPAC.mjs":[1135,"c3e4e27da5e8ce16dab7d20c06e4b5ad6b3c6a9ed330d994cff97a93e3bf6a2b"],"/scripts/rebuild/bundles/metadata-page.mjs":[107595,"1ab8e71b7085c0e625cbcc35896d98bb51f676ec690e934a7ba11a7e03866921"],"/scripts/rebuild/bundles/reader-library-runtime.mjs":[27024,"a687c0f48d35c50de40e216788e231c5a3b0a1ecb4883b6a7fa20918427fc98c"],"/scripts/rebuild/core/adult-content.mjs":[376,"2a4d1ede7af8798c4774d7df58c7e1eaee0a6f9b753245154f8c85ee9daf61d7"],"/scripts/rebuild/core/api.mjs":[40046,"2b055d2a7991ae97838a3149c98ac02114f6ed3e431fb53d079633d30e560438"],"/scripts/rebuild/core/app-shell.mjs":[8084,"67b7b3a412de35a9d550bb464d468f97de3d079b3b9d28090bbfbcb3632e1269"],"/scripts/rebuild/core/appearance-history.mjs":[2058,"0619c8b33756179343af80723c2d82900cd0498bd41d7cf901166f17aa28ad41"],"/scripts/rebuild/core/boot-recovery.mjs":[854,"f370390b73e1704723dff98d02b93f21300024097ff46b02aa9acdb9d042738d"],"/scripts/rebuild/core/bulk-job-request.mjs":[3624,"a90032fc0509af0d2f51cb840efd53222e0acd3eaff31ff6e1a20223b9c95fb9"],"/scripts/rebuild/core/cover-assets.mjs":[454,"d46647435980f7431f7dc28c7a29ec580f90243b8bd4afd30457892eb53980c3"],"/scripts/rebuild/core/epub-export.mjs":[7535,"e0bb3da65ca97de27026de90b1cd38f2a72430d459032421bd1be8aba0977136"],"/scripts/rebuild/core/feature-fragments.mjs":[13758,"3e8693135dee6ca1c341256a77cbae62df6023cfe04e976226c82f81d5b38bbe"],"/scripts/rebuild/core/foreground-idle.mjs":[1377,"983e6cd35ec2e09fee0a14256d6ac9a8c7858591fab1f9e8040a035300a50b44"],"/scripts/rebuild/core/foreground-poll.mjs":[2456,"13cee775c23c3d13c477d4f4286909a299ddac8fc0c654ebe21705ac7f2e940d"],"/scripts/rebuild/core/localized-file-input.mjs":[1217,"60f87d1b1b81a82223a95dde280119b1461d7c58e64b76bca21028b93049b136"],"/scripts/rebuild/core/offline-shell.mjs":[5258,"ceef371cd0f3bddfef8638370d1b5e6e1b7f349862d61f3c00c6d030b84038dd"],"/scripts/rebuild/core/offline-store.mjs":[26442,"7c2075a91c47db1e0bf2768fcfce53cb48ba9524d10c6b82bb43bc9afea3807b"],"/scripts/rebuild/core/pending-storage.mjs":[2071,"9877fa4d03ef79d09fc4341c958772e7b872ea0385fc7014cc84040824da4ac2"],"/scripts/rebuild/core/performance-metrics.mjs":[4446,"73bfd24826e30409f5824593bb7437abb1748d003e254b33292fddf1e3ca55b3"],"/scripts/rebuild/core/progress-hydration.mjs":[1113,"1d84f17e5770215728fde3fbb6919a302433179a2f19aadeedbcd35466978957"],"/scripts/rebuild/core/progress-novel-hydration.mjs":[6819,"2712ef88a72bdffa1836434c21ebeb414887a568a0cfbda781e01ed0ecc77cc7"],"/scripts/rebuild/core/progress-persistence.mjs":[1438,"8b605711cfc4dc2983dd93c046837122ad55c348528706266ffed4d60e92d0c9"],"/scripts/rebuild/core/progress-storage.mjs":[40076,"fdc41a6c08a9a8de91d5e93ada867e8917075a31ac08758ad421018d8772fc76"],"/scripts/rebuild/core/runtime-errors.mjs":[878,"7c23677d6601eb55fe6c9590c5e01aa4053be4d6bf2ae8b77b2572f650741dfc"],"/scripts/rebuild/core/scroll-to-top-loader.mjs":[2923,"5792ca2c0943b5dda1d56d447e967f3c512512b5e51c71d903561e5bf67f031a"],"/scripts/rebuild/core/storage.mjs":[5657,"f0c21e37f0a60e4cf8ee1d23050f972d5d2aa2e3736638fb1cc8a1edf81415e9"],"/scripts/rebuild/core/ui-locale.mjs":[833,"6ddf3b74306fedb5302cb8e84cd2774fd3e0ae3c7aad864b8322fe848e37f621"],"/scripts/rebuild/core/user-scope-bootstrap.mjs":[5520,"23f3cb8c9a54e4e4afe6f9927be6149222a2edc3cc23847b9e8cfa723bf64431"],"/scripts/rebuild/core/utils.mjs":[9011,"5a114ea20c11b13625ea539822419a54194a6c9dc107343d9cf8d77647b811d7"],"/scripts/rebuild/features/bookmarks.mjs":[13752,"e03c9e065dc558cc9112b565f810c86f2d3ce64c73b52db841ab3c0e0c6d8900"],"/scripts/rebuild/features/bookmarks/bookmark-view.mjs":[5619,"a8b17f5bdc72d02b1d90abdd0339ed24a956b457d5238e8c53a332b70462b229"],"/scripts/rebuild/features/bookmarks/model.mjs":[5852,"f0d8f99a3e17fa41badd458210697fe53cb3c1275c82c4c4e52e535ac203f375"],"/scripts/rebuild/features/bookmarks/read-data-cleanup.mjs":[8334,"11ec317ad07a620f452deae5b5a7ae8e7026cd0ae5135d3c306528014f7badb9"],"/scripts/rebuild/features/bookmarks/read-data-import-array-merge.mjs":[4386,"e02cccb41c1a0d81fd4fd64ddaf0198efae8358900251b7d1652880d215acf4b"],"/scripts/rebuild/features/bookmarks/read-data-import-constants.mjs":[962,"70a43a692f3e0ce6b882a2659d06f05f37194b49938b0a32b740cef05c8a9f68"],"/scripts/rebuild/features/bookmarks/read-data-import-detail-builders.mjs":[7853,"9ae31158319e3ff418722b7987d45e42c89368c4c4ab2c6aca43acc413a79713"],"/scripts/rebuild/features/bookmarks/read-data-import-diff-export.mjs":[9041,"61e40dbdd0f69b8edef2cabfc03b28c83266151221cdfa7262c07cf2d7d4eee6"],"/scripts/rebuild/features/bookmarks/read-data-import-merge.mjs":[372,"8e4e5909c68a59ab07ea14986a8b625c051d27c3b45f0f42f4092ceb0ee65850"],"/scripts/rebuild/features/bookmarks/read-data-import-progress-merge.mjs":[5689,"288f58e76b7b131bdfbe789729f0d24af8ca77e6028a69abadfd46801ca7b6fa"],"/scripts/rebuild/features/bookmarks/read-data-import-user-tags.mjs":[3923,"10f63640815d8879a709571a6ba012a23f1750b2b967caa9916f0e85b91e6766"],"/scripts/rebuild/features/bookmarks/read-data-import.mjs":[6093,"511bf8c48870dd8718117839f94c0494481dae6d1f0ca380568f609952a90190"],"/scripts/rebuild/features/bookmarks/read-data-modal.mjs":[23812,"04caf9f480b73b9ddc91472b200c3d7005587cd9048af6d4cf02b427fc6b4bdf"],"/scripts/rebuild/features/bookmarks/read-data-model.mjs":[8475,"faba678a7dbabd217d16b3fad261b6cbd7fffcbe6c05df616b5f9af4e5dda28e"],"/scripts/rebuild/features/bookmarks/read-data-preview-bulk-toolbar.mjs":[3108,"3ecd9af4893722497f2505242208925efd4ac8a2c8d001838c21ef7bbe90108e"],"/scripts/rebuild/features/bookmarks/read-data-preview-detail-modal.mjs":[5100,"77c962a7542b43a067dfd8310d2bc33a92fb221e4c102f038cf3103a0343cde9"],"/scripts/rebuild/features/bookmarks/read-data-preview-entries.mjs":[3314,"3e145e9caecec310bc39ac271a3f1e76716f745a2b3464e4c1f835d129bcce09"],"/scripts/rebuild/features/bookmarks/read-data-preview-filter.mjs":[5685,"1ca7718393b97f3ba16dbd1df9a41a46860a80d119b65a26877bfa35d3793368"],"/scripts/rebuild/features/bookmarks/read-data-preview-results.mjs":[5427,"ac099f323e71cf9bec52913e7439270790edf63ec5537fa99b478f5b3a239ba8"],"/scripts/rebuild/features/bookmarks/read-data-preview.mjs":[5216,"1f98bfafca7bf042b51197934305de2278aae7128f421576e04d9f3fad54e491"],"/scripts/rebuild/features/bookmarks/read-data-rollback.mjs":[12397,"149a79ce3f4ea86c5f535a6534d7521f2de12c1fe6314067f258ca7b4a60d879"],"/scripts/rebuild/features/control-layout-defaults.mjs":[2353,"dd94a51bcefcdbee1acb162aa21b25f71173c37986038313945c94e570ba3c7a"],"/scripts/rebuild/features/control-layout-model.mjs":[4069,"172eb6727259dfdd27f03087ee25c4439432c5babcd89db6ef1593d0b790df26"],"/scripts/rebuild/features/control-layout-patch.mjs":[233,"26f371f9d89e681ac6352ad00484085d4450278b2a1ff82fde05fcf41623d3b4"],"/scripts/rebuild/features/control-layout-sync.mjs":[7094,"d696088246b4a782fc0f2f1c2ba080ff59006738fd3bee2ee51e8dd4f988b8a6"],"/scripts/rebuild/features/control-layout.mjs":[23463,"e1b559a99243822ef5759e7bbe6684d3cdb568a1998fe2bba3332a0e29266d7a"],"/scripts/rebuild/features/control-toolbar-menu.mjs":[6261,"2c6d36e29be7b402c38189f0444ce99a1df58e9f7be3ae4b5dd31607b3c0076d"],"/scripts/rebuild/features/devtools/controls.mjs":[3696,"8ff14fef64d01717b0c4db385757db13b5ddd8bcd8a1c654036c220d157fe8b8"],"/scripts/rebuild/features/devtools/report-formatters.mjs":[3505,"d4f619495308105f154bf555266fdcdea4dd36da180663c006244cbbec006dec"],"/scripts/rebuild/features/devtools/report.mjs":[14549,"3241b2bc51ab2806e49fae5a472a5c3eec55cebc9a7be2041d1581b667d99821"],"/scripts/rebuild/features/gamepad-modal-input.mjs":[1137,"41334cf7f7248643102aac1754fe2597ddd21e12c3188ea08d66995970522edd"],"/scripts/rebuild/features/hardware-access.mjs":[5206,"b32fc429558f0e50d516042b4f6502a347a855ea4f1fed0c93ba6d5a4b204637"],"/scripts/rebuild/features/hardware-actions.mjs":[3713,"f06142dccd18910480ac314f679e5e165942269f07333aada1f0a68165521930"],"/scripts/rebuild/features/hardware-input.mjs":[18318,"770c16904c4f72fef41aadd267e81032a954299004c07e757e4a44a7818948da"],"/scripts/rebuild/features/hardware-navigation.mjs":[8253,"2cb373b04699ad0ae402b52e2624cdc2453d832746b1285e6caeabb5bdb0732f"],"/scripts/rebuild/features/hardware-reader-loading.mjs":[576,"773e156f014df8c7c60dff83116eb82c0f64221d1ec0c10e4fdbec7baf953fed"],"/scripts/rebuild/features/keyboard-modal-input.mjs":[4500,"94b396a642083c63c84347ab549db153d5f87e694413af31ed179b608a6913ee"],"/scripts/rebuild/features/lazy-features.mjs":[21922,"687806828906c8ebd035a3a580db678f4ca3176aa3914aaff58d35f48f0049fe"],"/scripts/rebuild/features/library-access-reconcile.mjs":[6840,"32cddf1b8850a23a1abf9b55481e409f46cd171deb8a4d118b7f98cb6e54c6df"],"/scripts/rebuild/features/library-access-state-filter.mjs":[4350,"6a0cb7064a127bc586d5f5ecce90c0a87392e0e4aa247a8be6dc7af82b702298"],"/scripts/rebuild/features/library-action-audit-diagnostics.mjs":[10391,"a4fac0409765391c1ff6a6f76d805f3d9073422f0a06b930620f7313c19b09eb"],"/scripts/rebuild/features/library-action-audit-runtime.mjs":[2340,"7e847941f01e94dcceb2c16bc466471b42745a2e2a40907ea8718e06a46616d3"],"/scripts/rebuild/features/library-action-audit-summary.mjs":[2017,"6704941a967506eb208de4af6c3ed4f50aae87994c24530d1699e972b11f4322"],"/scripts/rebuild/features/library-action-orchestrator-bridge.mjs":[14128,"0f4086925bee5375f006aa9d6fb014e0e45569f164bd58806b569feca627097f"],"/scripts/rebuild/features/library-action-orchestrator.mjs":[8274,"d5c4ea7e9f09e4ada5184a8b6c65b80c277c4a54f8296a1c68412df8aba6c596"],"/scripts/rebuild/features/library-action-prompts.mjs":[2623,"746281b76b7e088641a51d5e53b4aa1a65a59407b822c39c4d98ff5f8a566ea7"],"/scripts/rebuild/features/library-activity.mjs":[1794,"62c5f9cf6daff93bfcf2d4957bbcf0f88a6717ce1530e742891248df6278e0ad"],"/scripts/rebuild/features/library-adult-display.mjs":[5543,"2e2e3c1830ea3013b5ad71ce4fe4b0cc5205f33ab4c25513200ac9ee503ac9cb"],"/scripts/rebuild/features/library-app-api.mjs":[3872,"249aec5bfc82663fc1ab25a8e45df54936bb72470570c001d857b506bd18244d"],"/scripts/rebuild/features/library-async-event-errors.mjs":[696,"a726ddc899bd72ba163367e64eafe90e613ced7c5ccf32e21de12cfbd8edc94d"],"/scripts/rebuild/features/library-bulk-selection.mjs":[75971,"5103bea5443f28197def03217310c28bc56b58d478fc51594068df9fb358c3d6"],"/scripts/rebuild/features/library-card-size.mjs":[3509,"489540854d5b7807590df0196011f571698219bf268c967454ffcb8d9b1d7d84"],"/scripts/rebuild/features/library-catalog-loader.mjs":[5674,"bc4f70396f68a1dc0499509e0815f31cb5125c69e931fd26054afdddf33e3ac1"],"/scripts/rebuild/features/library-core-operations-bridge.mjs":[12262,"8cb6c1e3d56c0369094de8ad62051254ee720f0f71aa549ebf7fa33320efdb98"],"/scripts/rebuild/features/library-current-selection.mjs":[2880,"ab5f339ef30a9bc33a16e4b91206e9df90fb7b3029abf2dc81b3729e735bd30e"],"/scripts/rebuild/features/library-drag-drop-contract.mjs":[5298,"f2745e4e82d029d9345f5f9cddda77a6ea72180585d3e40665b8a718493b9366"],"/scripts/rebuild/features/library-drag-drop.mjs":[9157,"cc76c75adddabb84823bb4fec33c1c6b1a8984a9d27812bb22ce08eaeed302ab"],"/scripts/rebuild/features/library-empty-renderer.mjs":[2548,"fd59d19ad942af32af2e4fcaa7df2ccf11dadcea30f1256b7a70e02118855fc3"],"/scripts/rebuild/features/library-event-delegation-bridge.mjs":[3429,"2bb0c6c4f924ceafabf8ec4ad4f16d3d77cffdaa6958e307f4e8ee95745a474c"],"/scripts/rebuild/features/library-event-delegation.mjs":[17936,"4a6201f7ee45178dd3706181d2c68ba1a9c626f742b418ad830e2e119ce90a2d"],"/scripts/rebuild/features/library-explorer-renderer.mjs":[17992,"9bbfdf082737198a7bc3815e0f050ec21fa1455247125e30d8b95ddb1c535dc5"],"/scripts/rebuild/features/library-extent-badge.mjs":[896,"9f6ccc33bd0b26d9740877a5bf7445b96bfaed4a5603354b3bbde4e61fbd1e65"],"/scripts/rebuild/features/library-facet-context.mjs":[806,"1a9d8193c60c57f61d1f12a728e1ddf2cbe9a58bea9a009e1e9adb071f1469a5"],"/scripts/rebuild/features/library-favorites-bridge.mjs":[764,"b53b865a5841a6601517ad43ae6196736f2c1bed933a300e7e4f1689d6423501"],"/scripts/rebuild/features/library-favorites-runtime.mjs":[1939,"e4140869ab06eecea9127bd224a7078ba5238e92291d398f65e5009597a88399"],"/scripts/rebuild/features/library-focused-path.mjs":[2227,"49d12f2c8cd782027a73eabd94b10019e59f5bf830d280194f700a8ffd594d91"],"/scripts/rebuild/features/library-folder-filter-picker.mjs":[10553,"05e7846d40e9b715bca2bf1ad2a288dd7d781e2f81acc669432c0625f6ee72ca"],"/scripts/rebuild/features/library-full-renderer.mjs":[5828,"b8110bceba762d8cece5f59464c0fc68b56272c233ba3a490cf79e94ce1af9d4"],"/scripts/rebuild/features/library-gamepad-navigation.mjs":[17900,"93756ddbff55ae4f09b30634ff9a1690f561e5f00d1431475b1f1e3af480f97d"],"/scripts/rebuild/features/library-header-actions.mjs":[3846,"d633cad0c2c65b9e068da9c196585ef2a2a070143168b63b04cc78c4d93871e0"],"/scripts/rebuild/features/library-header-scroll-state.mjs":[4628,"3bc77fb0603975e664224bdba812a98808b16810e9c97108767cf421e1089cdb"],"/scripts/rebuild/features/library-install-controls-runtime.mjs":[7819,"3c7860b22df4cdd36ef2a1bb22ee3ff11f59d9a2a01db75e99ac210561c207a4"],"/scripts/rebuild/features/library-install-orchestrator.mjs":[8016,"25abb5271a48dedebe3c142dafb41bd34f255f79db8cab01785082239d987ddb"],"/scripts/rebuild/features/library-list-actions.mjs":[18132,"e44e5f2af3a153bd0d98bfe83c33bd33ca9bc61cd6a79fb7d17f27f7693dc6b4"],"/scripts/rebuild/features/library-load-state.mjs":[8906,"8f3d3884b18c8293cf65331587c7c336c9a37de8a1eff3477c7517f2f089cab5"],"/scripts/rebuild/features/library-local-folder.mjs":[16020,"64cb4b2446beb8d15a02b1a752adf208a99200745a9674a3ff050ca34a476201"],"/scripts/rebuild/features/library-local-tab.mjs":[11146,"f10603207c40977f06685b6e7aeff51b6284d066c675622da044e1d9e551a0f3"],"/scripts/rebuild/features/library-logout-runtime.mjs":[1904,"9d44a831a25d62164a035900d55a5f1ff9a6ecb2208eb2df79c8b516daa20583"],"/scripts/rebuild/features/library-metadata-runtime.mjs":[51768,"03c71400509c089ea604f0a1ff41a7bc5e1e3636bae8ed6e5061e6ec347e2280"],"/scripts/rebuild/features/library-model.mjs":[28843,"5b31cfbe4081155afaa0c410d7217e91373c73dd23ecb0b48c95474f2270602a"],"/scripts/rebuild/features/library-move-picker.mjs":[5460,"84c708a8914ddd61036faaa75f337ecf7313bcc3f3124c99d33c820b2198efe3"],"/scripts/rebuild/features/library-mutation-actions.mjs":[1996,"35aecb2fd44102c5930fb19dbf7281dfb84e6b36c90909bc80d8953967332d3e"],"/scripts/rebuild/features/library-mutation-formatters.mjs":[2017,"17a9645056a5ee2fbeffff8203331d1cb072f6a5020c8acba89167b46fdffbf6"],"/scripts/rebuild/features/library-navigation-actions.mjs":[8702,"b0b866643f9b35e0211a7d87bf94d42ac59e3cafac1a60540e2a00ac07d86a4b"],"/scripts/rebuild/features/library-navigation-bridge.mjs":[1421,"22ca525b23751fd16e4563a552994f1e94d8df638ebc99d64266433e467ca767"],"/scripts/rebuild/features/library-navigation-context.mjs":[4882,"3e3d8c50a419770c5d1d460df444a3a961e7a8893b2cf29a2d81d7ae8fbfeeba"],"/scripts/rebuild/features/library-page-startup.mjs":[2337,"718f50acb61b24cc6917aeae2ddca75ebe9c79de037df0923c6facb1c859b44c"],"/scripts/rebuild/features/library-paths.mjs":[2295,"a304301447195378b6a86b40e70ba842c1181091d5fff694383340892a1862e8"],"/scripts/rebuild/features/library-personal-trash.mjs":[6934,"a9ef53022cbf9bafad09af9668ede34b92e7c27047bd810d2b61de3b3f0dd3a0"],"/scripts/rebuild/features/library-prototype-diagnostics.mjs":[2562,"7014ba63e8449dc4e1c723ae257edd576077c031625ade22da23cfa5b2e908c1"],"/scripts/rebuild/features/library-prototype-rows.mjs":[8009,"b9c826308481866f74a687c316d6b8bab9acf7ba62c0c90c703d1c7f4afd488a"],"/scripts/rebuild/features/library-quick-actions.mjs":[6266,"99a10374e8b481df549ed94c9f476caba1f3b673cebcd3407c43dae480d4f6fd"],"/scripts/rebuild/features/library-quick-list.mjs":[27622,"810a73e54166dde33ef271af79da1244571ac76b66b3cd99617e7277ccd1649e"],"/scripts/rebuild/features/library-recent-sync.mjs":[1931,"b8098d529a271bc0105e0bd6f20864c9b915b546f098268b043ea24acd2aab0c"],"/scripts/rebuild/features/library-render-options.mjs":[705,"68a6e7cfbff7a5af8d310f888a4b1a043c4630457ae95a741cd717b17fefe5e1"],"/scripts/rebuild/features/library-render-orchestrator.mjs":[4425,"970931f62f21f9b3bfbd1fe66eb9ac06adddd33ad45ed3c0778f8d43c54b4be3"],"/scripts/rebuild/features/library-return-state.mjs":[7622,"4915e0e0f92a9df7fafa4afc198200f2a4fc35fc3bab9cfb422d2bfc1e2f2a1d"],"/scripts/rebuild/features/library-row-diagnostics.mjs":[11767,"bae4bddec52d291b4d04d4cceff4f3a79fa301e4e355abfead1aa64d9e07dba1"],"/scripts/rebuild/features/library-runtime-config.mjs":[5293,"93ec489f115720a853e68ff7e519d3d02694a7b2422c0b649a8f1df89e6da29f"],"/scripts/rebuild/features/library-runtime-dependency-bags.mjs":[6299,"990b1bb2d8ecf8fc729540785c0df0c635903f966b88a2bb45a2abff3fa1a4aa"],"/scripts/rebuild/features/library-runtime-deps-bridge.mjs":[6128,"e3b095457182ca0e1a79edad47272bba458687a4f5921fe8395cc3a0b8bc7e06"],"/scripts/rebuild/features/library-scroll-anchor.mjs":[5364,"85d13c61a3c23bfd082dbf2e49b18f8327f246721959175451a35a8afc69e7ff"],"/scripts/rebuild/features/library-search-history.mjs":[8116,"8742888714e4a3ab781efa962b73e4a4c10655cb7d7fbe0f3fae1fee0956690e"],"/scripts/rebuild/features/library-shelf-controls.mjs":[31151,"c69acb0b488c8ab07144b279f97085033f8d08142b08e3ee3ac8a6674f69e79b"],"/scripts/rebuild/features/library-shelf-display-patch.mjs":[3447,"24e9b2a614c8eae9ecde20a6368c7c441874cdef4960eae0355d0bf1cf1be6a0"],"/scripts/rebuild/features/library-shelf-facets-runtime.mjs":[6251,"64cae868b6359ec53128086b66060e1ed13eff06c866c3673cd6e06a0b53d311"],"/scripts/rebuild/features/library-shelf-filters.mjs":[43433,"f7f98b7ad3756bebd0e84a9aaba43006cd787d973892f1f9cebe8ab3cd88bfe6"],"/scripts/rebuild/features/library-shelf-live-paging.mjs":[3307,"d6c72c3d62ebe7941f9e235226b668d93cb0daf16073cc978ccca161b77a11e1"],"/scripts/rebuild/features/library-shelf-paging-contract.mjs":[6521,"a4eaaba0d910e2d91880222a929c462f837e15d20e9f92c8a95df7efde63149e"],"/scripts/rebuild/features/library-shelf-render-runtime.mjs":[29682,"5f7de9aaae01eaada4d9bc18e33e6b85eda31370f9edabfb15a84803bf1154d3"],"/scripts/rebuild/features/library-shelf-runtime.mjs":[57797,"eef232bec520fa9a99d7354617d36ce1abcf70ec97ec5f4b688e11929b925e8f"],"/scripts/rebuild/features/library-shelf-scroll-view.mjs":[3601,"fdea97c10cae7c9e2e6bd40c6fa2f1a31502f156acc815880929bcf5763171f9"],"/scripts/rebuild/features/library-shuffle.mjs":[4217,"5605a1b19d88a7d79371ff8a280e4a01ddc20f9aa1f09535ecd908dcba117fb7"],"/scripts/rebuild/features/library-smart-shelves.mjs":[12220,"d9ccb16db49f23fe8ade5d3ccba174661e4063c4d02be360bbb0956d97c1a190"],"/scripts/rebuild/features/library-tag-browser.mjs":[4470,"ebf3f0f743640e37b8819025fba4d80e09799286202f10ec44cf3de86278e986"],"/scripts/rebuild/features/library-tag-facet-pages.mjs":[193,"5d4ce70b2bb1d5d3d8bcc63771ca99978cab126c874b982e61c1603d202ade37"],"/scripts/rebuild/features/library-tag-filter-controls.mjs":[8626,"b97bd8e2d8ab522b3258d8e043599599082094778944634768bbe78b425d5aa2"],"/scripts/rebuild/features/library-title-jump.mjs":[10359,"1d6f49619883b3bec0e54258555c32e2408ada5744255f4aacaa9f71f87a27d0"],"/scripts/rebuild/features/library-trash-runtime.mjs":[36267,"66970d9c79e47db3898be9aaa2c6084b37192b1b326fab17f493ebb539318023"],"/scripts/rebuild/features/library-tree-render-fixture.mjs":[10590,"42850c89e89180d58b8e5e73631dd18765ddbf22d147dc580386c85e2d41c75f"],"/scripts/rebuild/features/library-tree-renderer.mjs":[10119,"95c63db0e9ba68052be7226131982dfb9fbdde8caa6702313a4d0eeff7fccd88"],"/scripts/rebuild/features/library-tree-runtime.mjs":[35580,"5d06b1ca94e85c9331db335d8ccaec02adbe11efe52473ac5149ae649dabc202"],"/scripts/rebuild/features/library-user-tags.mjs":[19068,"9ac0f263c0759da1f18a80fd550858ac24331104ed82b19ba808fa481267f853"],"/scripts/rebuild/features/library-variant-file-delete.mjs":[2509,"20a646628cdde14f02da142ca725a69c41ade900f8c8048f70cd4abf3e263d47"],"/scripts/rebuild/features/library-variant-group-dialog.mjs":[33049,"d0b3a5c6af9075df26024223828d9d4a04654963520e6fcaf3eb0c8c20741215"],"/scripts/rebuild/features/library-variant-local-merge.mjs":[6476,"a5843ae51857f9570ae9ef16e1ab33509151992b6d8a75fb193d35172eadc806"],"/scripts/rebuild/features/library-variant-representative-dialog.mjs":[12643,"05a0a2891a76a2c4fe92bbc85aeff43ab07c60959c010376801ef33eb9f428c0"],"/scripts/rebuild/features/library-virtual-auto-fallback-reset.mjs":[1271,"66313570f7a909e7b6ad7b6641774afeea4fdfec9aa8cb0598660bf89f26f185"],"/scripts/rebuild/features/library-virtual-diagnostics-capture.mjs":[1394,"8664ad3d2b9750e8e8817c5d0419ad801e0442ad498d83dbff646ca77918bcfb"],"/scripts/rebuild/features/library-virtual-diagnostics-event.mjs":[945,"6b34805a50bbde9d65b92a9e5fa86b6fe47b69ad641683fc61f1c4018e2d365f"],"/scripts/rebuild/features/library-virtual-diagnostics-formatters.mjs":[4600,"a2c93f076dcf5ebce3e7dd47e70ed50022f6c7db227359c447c2d08bdfed6546"],"/scripts/rebuild/features/library-virtual-diagnostics-summary.mjs":[2472,"a1145f34a96b98faa60e4b0a1fae9e286adc04bffe40eaaa75e90d0984954263"],"/scripts/rebuild/features/library-virtual-fallback-policy.mjs":[5565,"3c0423e5596c2fc8855ab5ae6bddd8d7a096644b3c2c5799b58fc584e76d6e4f"],"/scripts/rebuild/features/library-virtual-gate-audit.mjs":[4754,"7a464bed33b9c3b2e6279e061f8d3e4d2add3c0a805b0c6241ea92576987cff2"],"/scripts/rebuild/features/library-virtual-gate-detail.mjs":[1558,"b7f3f52a86bcf3a850e1679d2757fdb1cfae1a431ae876b01759248f7f04b113"],"/scripts/rebuild/features/library-virtual-gate-diagnostics.mjs":[1608,"ede03c29588239eede03baeb8d21ef11aeefc29c6a9746a9952e90b37cc13669"],"/scripts/rebuild/features/library-virtual-history-record.mjs":[2923,"24e55a619502d0e3c4b340e28d4e97832e2c532c9203fa6a7431148ff67590d4"],"/scripts/rebuild/features/library-virtual-operations-bridge.mjs":[4157,"01566c81a90fcdcf193baf6b52e4a3179da52c9af36475960560f52829d44327"],"/scripts/rebuild/features/library-virtual-prototype-window-diagnostics.mjs":[2816,"0df6dc2d0454eb56bda73a4b835b3ade18f1e8c700da0bf7599f208e135d728a"],"/scripts/rebuild/features/library-virtual-recording-runtime.mjs":[2930,"77d0dcfc0532fd3c6d23f24fdc095442c2b63ba81df3613eb4a2f4f342a36730"],"/scripts/rebuild/features/library-virtual-render-cache.mjs":[4758,"dd45da70b13082eb56b5983d763c8a49082a8cd575b2ee9be8c9b840e94adb9a"],"/scripts/rebuild/features/library-virtual-render-reporting.mjs":[6899,"e9d41eedbfe8df31d8522a44c31ce4b9e672b6cf33ff5a3b0b299fc83c214b60"],"/scripts/rebuild/features/library-virtual-render-runtime.mjs":[11136,"a36461030756c3a5e05751bee510c64624af1d8ae1c08630d6c97b24f1d9de6f"],"/scripts/rebuild/features/library-virtual-render-scheduler.mjs":[837,"63ad3df0cc5496d7f36f59064316eb52f4cdfdded3c1014215be08e4e6a43396"],"/scripts/rebuild/features/library-virtual-row-inspection.mjs":[7179,"7f4a83c49e3a07c5e383c6af66419c135fd8b8574518e3d75522c1b36e4e19b5"],"/scripts/rebuild/features/library-virtual-rows-runtime.mjs":[4895,"1d8e906e5c43e7e3d00e3cc5695cae99861742a67216bcb3c816a37781852a09"],"/scripts/rebuild/features/library-virtual-runtime-state.mjs":[3339,"2a42cf133b761b03d2456eeb7cdadb6b2572978955f295d5294263b67d698e95"],"/scripts/rebuild/features/library-virtual-session-diagnostics.mjs":[6634,"aaa9f6ea41be2cc6b3497b6b0bbae846bb2a355593d6053f4c9add005e6f6162"],"/scripts/rebuild/features/library-virtual-session-fallback.mjs":[1095,"4b4b0386b66d3807fc1e27739ad154287ca52a28cf4f06afeafcb4f328a5bf56"],"/scripts/rebuild/features/library-virtual-session-payload.mjs":[1826,"295c97eb8ba56a34eb3fa5f409436f537d0757aa804e71e47b12efcfc95ef204"],"/scripts/rebuild/features/library-virtual-session-runtime.mjs":[3797,"f805f09a37a680afd87706b5ad55f29596225202b258ca11a73175e31e4854fb"],"/scripts/rebuild/features/library-virtual-trial-diagnostics.mjs":[23573,"d7dba7712d69fe234ceb55ae8c0e87aeb9ce77273f6cec0c0f8a08dffa1450a8"],"/scripts/rebuild/features/library-virtual-trial-runtime.mjs":[13446,"c662e199781c95659ef1b57a5c4a2265480656ed009e2ff3e9ac0c6e5420c0f7"],"/scripts/rebuild/features/library-virtual-window-renderer.mjs":[3743,"58cbf8b4908eb7c5f1fa48307f20a34773f4920ae7d2d7b2305d52f370b10dd5"],"/scripts/rebuild/features/library.mjs":[17535,"8f36bd9518a16f8aae4ab606bcca0196034ae8d099dbfdf5378d04cc24e2a3b4"],"/scripts/rebuild/features/metadata-comparison.mjs":[1786,"d8a95dced94c11f469272b37e4d8182c093cf81d8b73117043b36fe1c77f02ad"],"/scripts/rebuild/features/metadata-gamepad.mjs":[13422,"000aa7d72434b511d7379a910fc03ae3ce4325d3da5b63e7fe2d04e2c4f8cbe4"],"/scripts/rebuild/features/metadata-job-card-patch.mjs":[2631,"5a350129b946166ea42c98d0fe6535735351631308de33f5560c690d4fc6e853"],"/scripts/rebuild/features/metadata-job-cards.mjs":[6383,"6b9fd68ecc62e8bf86fb97a540c0e835009c5e6305ade21d417967e19c625e68"],"/scripts/rebuild/features/metadata-job-render-cache.mjs":[870,"c13138f5028dc9ee49dc781f02d147249a5b986ed225c9ec945daa3df74e4357"],"/scripts/rebuild/features/metadata-page-bulk-actions.mjs":[6399,"620d0386581b8a73fa6c39ec3df101c3fb1e697da2b3347ebc816468c016e560"],"/scripts/rebuild/features/metadata-page-detail-actions.mjs":[14315,"5cda34371f16e2cdb81c0c8c3f1f4cc0cbc50d9a34c74ad395dc270d56f17dc5"],"/scripts/rebuild/features/metadata-page-detail-controller.mjs":[30028,"1447ef7fed3f3e2cf96e6a6b3e8476721fe3a8effad744239421cf9a491b4252"],"/scripts/rebuild/features/metadata-page-file-delete.mjs":[4038,"bfdcc92d2336adb4d209d67ec8fd438b41453690bdbd9e08f9d2c6cd77d9104d"],"/scripts/rebuild/features/metadata-page-job-summary-runtime.mjs":[10907,"cf2d92bb8cd6b4fa15d9374a3dc4ff856decc1c6d6e6d7519ee29d7445d636ea"],"/scripts/rebuild/features/metadata-page-jobs-controller.mjs":[17160,"279ed08f3a36b2801e47ced8aee1203223d7da8f0f4a05d4cf839fbe3f76c2cc"],"/scripts/rebuild/features/metadata-page-list-window.mjs":[2954,"867ccf7ff7c9f2f2aaa1d22f10b4c9c4f6b4bbad74fdb8f5dae79c16cbd2dc6e"],"/scripts/rebuild/features/metadata-page-move.77f9ee235d8e.mjs":[14416,"77f9ee235d8ec25f337b989ebc8eb623e02ff181c60ddb1e87e5c8c1cc88cea8"],"/scripts/rebuild/features/metadata-page-move.mjs":[14416,"77f9ee235d8ec25f337b989ebc8eb623e02ff181c60ddb1e87e5c8c1cc88cea8"],"/scripts/rebuild/features/metadata-page-relink.mjs":[5269,"6c6e00ef366e76136379ab8e10d9848a4b4a3c5bb705919f3462b26b9ce7a997"],"/scripts/rebuild/features/metadata-page-selection.7808f98f9fd6.mjs":[2041,"7808f98f9fd659cc1b153ace5fbe94f5e6c588e8cd7f5bf7a8482f08db53c46f"],"/scripts/rebuild/features/metadata-page-selection.mjs":[2041,"7808f98f9fd659cc1b153ace5fbe94f5e6c588e8cd7f5bf7a8482f08db53c46f"],"/scripts/rebuild/features/metadata-page-toast.mjs":[3160,"4f80adaee53dd28d954c664913d637bf28daaee6c69ad35e40081c404e060b5e"],"/scripts/rebuild/features/metadata-page-view-helpers.mjs":[4468,"856fd4e94a544097dcf51fb4062e91402f77e068e4d50d8a35cdc525f035030f"],"/scripts/rebuild/features/metadata-responsive.mjs":[997,"75bec28458b4f84f29751051218013e88507571f9dcdafa524d5ccd5737a49ef"],"/scripts/rebuild/features/metadata-wait-policy.mjs":[4260,"7c50649cdfcd3e425809b7c04ac80173ba73d6a3ae364737b5b2ff24079da89d"],"/scripts/rebuild/features/metadata-work-data-window.mjs":[7226,"9336e17dd5d8c7828eb3db70a10a7063c766d938c330f0d5d955a3512f7b2442"],"/scripts/rebuild/features/metadata-work-list-selection.mjs":[1713,"923743fd900ebcd53325601d64318ab54478df2b64d0707e8bfa3222c66d63a0"],"/scripts/rebuild/features/metadata-work-paging-coordinator.mjs":[8353,"f797e4d27244228401c92a109fd3b6bb11d6c88275eddae1f8a02a04560a9f71"],"/scripts/rebuild/features/metadata-work-summary-cache.mjs":[1329,"ff34eb9dba927eb3eb7791ac8fce33f45caa4b974fba255cb1556de5d720e645"],"/scripts/rebuild/features/owner-style-loader.mjs":[1103,"03c88c9b02e9cd90d0b524cd15099ce766f172405f2264e158f651fadcd85695"],"/scripts/rebuild/features/reader-library-bridge.mjs":[5242,"5a9cf764a94f6c25c1fad7eb17e1b28c609a5e452cc2f9bc7b171fa69d22b7d5"],"/scripts/rebuild/features/reader-route-intent.mjs":[2023,"511a539842387c17347d9deaea0f3099feef7724dbc49e123ad5d6b28bf80763"],"/scripts/rebuild/features/reader.mjs":[151117,"2ccbd2bb18cd790fd1b78e3e6623bfad575d438344d24a8654f099666fdc8219"],"/scripts/rebuild/features/reader/anchor-regression-report.mjs":[5744,"9bedd43fa53f2bf8bb4de8568325466036cb017bc1a362dbb6028abecf2bc735"],"/scripts/rebuild/features/reader/annotation-model.mjs":[2098,"d5e1900f5711c726bd1c2ea350bb1d1b21c91d4b060a417abc547e74d4acc5e5"],"/scripts/rebuild/features/reader/annotation-selection.mjs":[3814,"e8cb6db546604c8b3c20fca285199fac548071e565a6f546e6a010295608d16c"],"/scripts/rebuild/features/reader/appearance-gestures.mjs":[12520,"d4b1f693547cea0623ef0532c8714f1db1c7c810c3e54d899a775ceee73a2941"],"/scripts/rebuild/features/reader/cache-delete-formatters.mjs":[1378,"7f2627912a50ac4b167d9973a2b0a2991e0927dbe620c5161e4af66c6f9b44cc"],"/scripts/rebuild/features/reader/cache-diagnostics-unavailable.mjs":[752,"ca860e1d5683f4f10705aedd3c01c80fd7f9a0ff4aaf199c6abaeded8ffe66fc"],"/scripts/rebuild/features/reader/cache-diagnostics.mjs":[5171,"b9d6eb8f0a626e6dcf07a8e066622a8848542b81ed083fa49190bcbef6a27229"],"/scripts/rebuild/features/reader/cache-novel-stats.mjs":[4780,"c28e676c3077d6558364ea23ce3674beeb89d96ac97a4091bb41d2bbdb7de7da"],"/scripts/rebuild/features/reader/cache-prune-diagnostics.mjs":[484,"f431821df0fa8437bf9c48f1cfb593278d6838518e4d37f837697f8f5e4a944b"],"/scripts/rebuild/features/reader/cache-prune-plan.mjs":[4107,"8f67f56a4c4dceeeee7bb99ef32e49241b43c9353d232598c3a88a2db6d4ed15"],"/scripts/rebuild/features/reader/cache-record-formatters.mjs":[1594,"91061852452cab59aa47056f9098b85580dadb4e58b2f6ea33e1b94511eaa4b1"],"/scripts/rebuild/features/reader/cache-store.mjs":[61535,"adbc784c2b1b3d01b3c88d3e0c8e4285e75b3cbbd789bce5c4f484a653984a1a"],"/scripts/rebuild/features/reader/chapter-anchors.mjs":[2566,"30a34d6104a9e41bedf918c5c0b1598ea7149f6b75dc4b93aca86fef17f110a5"],"/scripts/rebuild/features/reader/chapter-drawer.mjs":[14447,"f00aff503a9f1c1e41c210115065f240d5310347021472a62f725092f0aa635f"],"/scripts/rebuild/features/reader/chapter-edge-gesture.mjs":[3176,"bea7087d958ed382883c4ec87a701d34550cfab2790c6fdadbc495402a1bc425"],"/scripts/rebuild/features/reader/chapter-end-anchor.mjs":[5824,"c4e4df3660afef655b9e02b5b07ce3e1ebf362eea89102f9c16b82d728d5c8e2"],"/scripts/rebuild/features/reader/chapter-measurement-window.mjs":[19769,"114e2527782e9afbcbb948334ca891cc53a5bdd231d8e0ff3f970f2a757303d1"],"/scripts/rebuild/features/reader/chapter-navigation.mjs":[3879,"f9da65974a1082302d02f7c8b222e5465d0509437308155e403c7971a2d64e58"],"/scripts/rebuild/features/reader/chapter-pagination-budget.mjs":[7817,"63fe6b24ecfdd1ab6d6cec49c457a56a075a2739710fec6611f043be44895e4e"],"/scripts/rebuild/features/reader/chapter-settle-anchor.mjs":[2537,"93115654102b93ecbc7d4a3691fd1500f043455058bd290a933f1b041b1ba27e"],"/scripts/rebuild/features/reader/chapter-spread-index.mjs":[9841,"910d349b49dc558dae3feefecc9ff9a42faf45cb1816c6aa715f4c7dd2a04424"],"/scripts/rebuild/features/reader/chapter-text-presentation.mjs":[3235,"2f0a022d1a2849ec162038f59db164ff85a37adf072d80ac7a52d99cf369124b"],"/scripts/rebuild/features/reader/chapter-view.mjs":[6246,"cb6c05ddff9de6e9e60bbda9fd90c0e18de440558c3a0d72a2b70a4d76055cf5"],"/scripts/rebuild/features/reader/chrome-anchor.mjs":[1325,"d0f62b762d4ed49507fa467be2f145daacd3dd9349e8839ddbe19eab079f9cde"],"/scripts/rebuild/features/reader/chunk-headings.mjs":[465,"45b128838d45d3a1a6b244a1914b817692df3544f0f4b3fe89a2ca7b8ceef51b"],"/scripts/rebuild/features/reader/chunk-window-diagnostics.mjs":[2349,"afea00b26a701497dd0e0e8c2a7d9966df9e54bc403f46b4eeb060abee655712"],"/scripts/rebuild/features/reader/chunk-window-prune.mjs":[1107,"b38aced095d23cc69b553077d691550de6040116059cdb7eec934fc0a72a9e1b"],"/scripts/rebuild/features/reader/chunk-window-scroll-budget.mjs":[2024,"efd32908159641af66ba7fe6570e55cff01b275c8604948a6343c7b829215009"],"/scripts/rebuild/features/reader/chunk-window.mjs":[15830,"1e3a9a5b3fb8460e5487f08d9041fba8960f8781b8ef74227e1f6deb6054b4da"],"/scripts/rebuild/features/reader/comic-logical-pages.mjs":[9886,"470dcb24c58405973a808abcf232179a2e792a434323db494fcf9d8b2b7f905d"],"/scripts/rebuild/features/reader/constants.mjs":[78,"edaae62087969460d2c1623abd1c97607e73e28e88fcf2340395aa19ac36e58c"],"/scripts/rebuild/features/reader/continue-reading-prompt.mjs":[3362,"04ec53f024629e17efe072217a832bc0500dedec568cabad22223d6196471b25"],"/scripts/rebuild/features/reader/control-prefs.mjs":[27463,"6e88059b21ed9ba1804584983bc22d14f82e61ec5b5bfbd666bdc7283bc24420"],"/scripts/rebuild/features/reader/coordinates.mjs":[29477,"59fcdaf0edbd0b9cbcf43ae6adbbc2bc1efaf19cb7081a53dcf4a040095c5ce0"],"/scripts/rebuild/features/reader/dom-actions.mjs":[12144,"da11b390ba4db3f8b2d8e04e5da1690f92e34765e44baf2114a7269d815c41f0"],"/scripts/rebuild/features/reader/failure-reporting.mjs":[1663,"acb7d5babc2d8df2340d0054760f4c070269c93dc973abcdac087540a76b1daf"],"/scripts/rebuild/features/reader/illustration-quality.mjs":[3870,"cefd0e04f388979c51cf1b008b1fbdc571e844eb7260af5f33a6eff6a1abeb0f"],"/scripts/rebuild/features/reader/illustration-viewer.mjs":[23525,"189ec8ae5a6fb1129ee1ee99b71842f8a758ef7bec309ec56fe5873e2a52daf9"],"/scripts/rebuild/features/reader/internal-chapter-controls.mjs":[5560,"145f94951e5d2dac378e33c9561d007453bbcb8c94ed3f1166c6120c1877d73d"],"/scripts/rebuild/features/reader/internal-chapters.mjs":[16450,"98286017ef746fa010dc1e027de7a9b7dbb6203c9005b6ff693794145e23c088"],"/scripts/rebuild/features/reader/jump-panel.mjs":[28471,"7909e3f1cdffc487e8f6e9ce8ec2757b62324f723bedfec825a05f2a72c2c244"],"/scripts/rebuild/features/reader/keyboard-navigation.mjs":[5826,"90b7d08a57c34f090d84a8f69a9de063b2926c3fac6adbe57167e6722213c8f0"],"/scripts/rebuild/features/reader/load-chunk-side-effects.mjs":[10661,"85e0a6969ffc2f509d41705de00941064a6528e51a971042a3a20480d61a8228"],"/scripts/rebuild/features/reader/manual-diagnostics-snapshot.mjs":[11459,"46a1c0c996d16d30534899d8eac13ab4d2fc3ae63cdd160de95886dc4fab3d28"],"/scripts/rebuild/features/reader/manual-diagnostics-storage.mjs":[8149,"a2a2b832e86cb400a09fa6f74430e950d7ffe661407c6744003e7483d791f6ba"],"/scripts/rebuild/features/reader/navigation-intent.mjs":[1872,"35c77d9895797802809927d445b35c262832306e5c34fcb8b1b304a94e51c3cf"],"/scripts/rebuild/features/reader/navigation-page-animation.mjs":[5137,"9cef86360fe7077e7d88b850d0fe399ef8f58ef26b7dd558dd1e7aba6dbbfc39"],"/scripts/rebuild/features/reader/offline-status-formatters.mjs":[4192,"fca058f5efcf54e8f3c2c5c551fb17f01c72de95295747f16dcf0007082b3d61"],"/scripts/rebuild/features/reader/offline-status.mjs":[15548,"ddc393913fb5174a74833332a285867c103378f23a43f1bfe9af9fdd01107a5c"],"/scripts/rebuild/features/reader/open-frame-timing.mjs":[2228,"b9fb3d71b5e75ba2cee67a65b3e4a09a0d37ae45cd19c6aaac6339525bda6fa2"],"/scripts/rebuild/features/reader/open-state.mjs":[2102,"53100fd52b6361a189d5beaf300392e182ca2e801ce7dc1cab929fee066bca3f"],"/scripts/rebuild/features/reader/page-intent.mjs":[2106,"7246412dbbe18107b08d59b31faf4347ac75fb449152efdcc7222f0586cdf7fa"],"/scripts/rebuild/features/reader/page-layout-settler.mjs":[1221,"dffcd9c0a8b677647a5c69c4e578413671b4f68f64053fb04176d0fecdf49b98"],"/scripts/rebuild/features/reader/paged-consumption-ledger.mjs":[1430,"7778dde0672d7a69f614f80d7cf7e14e8292018329087818e7aa2c9d2406094f"],"/scripts/rebuild/features/reader/paged-content-cursor.mjs":[16489,"8d6f329749be17e3e204cc9a756d3ea6a990efe2f2eaa47dcd613c6d2b0498fd"],"/scripts/rebuild/features/reader/paged-illustration-visibility.mjs":[2432,"0a1cd9561c7dca348f36ddde862429b75ac0b6f727fde32c1bcaad47c5a52074"],"/scripts/rebuild/features/reader/paged-mixed-projection-window.mjs":[10068,"36207bcb3dad6496eb3d1deb24a7d26b5232e5e16f17be92939de7f5e6432302"],"/scripts/rebuild/features/reader/paged-mode-bridge.mjs":[4427,"9e8051cbb9e240035045d3fbb20b280fdd7859805c91ed9db48aee3e08b240e1"],"/scripts/rebuild/features/reader/paged-mode.mjs":[90358,"46e0d2d93dbd84d252d7d8f5c9921781e9ed95a8c926ad193958bb1a4f1879df"],"/scripts/rebuild/features/reader/paged-mutation-filter.mjs":[1616,"3ef4d71598c7dd1281092a974b17ec721d1882fce6a294394ea830393df614d2"],"/scripts/rebuild/features/reader/paged-page-animation.mjs":[5250,"1b5f5ce583ca65fd6049f2a68fd16c1dc86426d62796e2fa7dd4b84ec0f8d975"],"/scripts/rebuild/features/reader/paged-page-geometry.mjs":[11449,"cd36a9d30bc54975e00706ea801ae395a35589b43f39d4c99d0eb77ee25d175b"],"/scripts/rebuild/features/reader/paged-page-surface.mjs":[18499,"c1e02520cfa6f79f30b647d87dad58fe1d38c99881935a8826cf89ad7447d6e2"],"/scripts/rebuild/features/reader/paged-projection-window.mjs":[7432,"f8a4d9b5d108ac5def5fd911ff086f86ea7b75e3bcb318b7c37c7148cce6e553"],"/scripts/rebuild/features/reader/paged-spread-cursor-transaction.mjs":[6585,"b474524edb407a5d83b55eae13bcf9df0f908a6dbd09388214cfb382921a70fe"],"/scripts/rebuild/features/reader/paged-virtual-cursor-index.mjs":[1156,"5961ea510ac693db57e35e87d6870980aa1af8c8664620b7c903feb8f0a5d20f"],"/scripts/rebuild/features/reader/prefetch-queue.mjs":[17689,"b4a929155865b2441b2bf375ccabb50c0e1ede69b5f1208bfecbb93323b911c2"],"/scripts/rebuild/features/reader/prefetch-schedule.mjs":[2280,"07c19bbccbccc412717aea26890f7287beae970c869d2115ff978a2165b85a7a"],"/scripts/rebuild/features/reader/prefetch-snapshot.mjs":[1323,"1727727ed70132a07c1a2366552f35219684e3be6a1caaf1e2ec4fba44387a9b"],"/scripts/rebuild/features/reader/progress.mjs":[54446,"86e99565edbb884cd0402779965de6f28668217cfe576cbc73851de3fca62463"],"/scripts/rebuild/features/reader/reading-mode-anchor.mjs":[6245,"a6a9f4e4ecb29033fa526fce0887f4f8933a7ac450b5cb2f5eef04421dcad8cb"],"/scripts/rebuild/features/reader/request-guards.mjs":[2107,"8d10232cfd852eacf436840e0c404e601501ba72b460ff5590d23575e07dfec0"],"/scripts/rebuild/features/reader/scroll-side-effects.mjs":[4140,"2688d38afae19e0f020815d16e30d410d9dd4e0c32ef8d2774ca900d88c15dfa"],"/scripts/rebuild/features/reader/spread-anchor-ownership.mjs":[1021,"4d852e2f4d39d667aa05204108bc9d9318bcf3bfb56116c5fa6f7046647abc0a"],"/scripts/rebuild/features/reader/text-blocks.mjs":[2992,"cde6d72c0d16d3248916c2937ccfbc2c123d681b73866087be81989bfc779431"],"/scripts/rebuild/features/reader/virtual-anchor-trace.mjs":[5816,"f107f66e18529b7482b51df80ccfe56d0080fdfbc09c6d3b9477e7dd5da653b7"],"/scripts/rebuild/features/reader/virtual-append-mutation-utils.mjs":[5417,"fcb329f3156cc61d11915c42433429fc82075ce5a32f3e8a6101cd02168b6b0f"],"/scripts/rebuild/features/reader/virtual-append-policy-utils.mjs":[2568,"22f46e9e774ec2e6db353e427a89874d84a29cb35b0814b46819ee7349f7ba26"],"/scripts/rebuild/features/reader/virtual-diagnostic-recorder.mjs":[451,"ff15f4a02beb6146faafff0cd6aa04a337edc559ff085332931a3d0d75bc9209"],"/scripts/rebuild/features/reader/virtual-layout-anchor-utils.mjs":[8000,"30e0e238f71053c3a6e877fef71a3dbce067223843af956f7289c72c741e80ff"],"/scripts/rebuild/features/reader/virtual-layout-diagnostics-export.mjs":[4973,"37f85f6ee6222d82700d93ccef999dfc64cf1a95619849d4bd281734aaddb8a8"],"/scripts/rebuild/features/reader/virtual-layout-diagnostics.mjs":[23729,"fb4f37e3e2e987e59961926fd59d1853790bc7c52530e2bf01213c19a5c7dd3d"],"/scripts/rebuild/features/reader/virtual-layout-report-labels.mjs":[4008,"e1a0505f0fdd5c1ba6d8e7dfd6095142bc5928929280097086dc7bb07a162a76"],"/scripts/rebuild/features/reader/virtual-layout-row-utils.mjs":[2116,"bacb93e1d6d948e4a489669cf208288a840d750e452617fd06f96f2fede01b47"],"/scripts/rebuild/features/reader/virtual-layout-state-manager.mjs":[19177,"5a656e0213d10100bab160307d01407f8ff0ca7deb378a585f7e04e3976111f6"],"/scripts/rebuild/features/reader/virtual-layout.mjs":[168958,"789facb443dea463a86f2b34ed8023b5fc8e6757f586d9767f7d4beac931d073"],"/scripts/rebuild/features/reader/virtual-native-scroll-policy.mjs":[16294,"1d6af4376b553b2759c82b661363558dbccd75bcf08f757f23b3f231d610abcc"],"/scripts/rebuild/features/reader/virtual-render-maintenance.mjs":[15384,"fc6a19b583753e1f4304e70a50f8831159a9d8b52c86c7c9975b48023699ece1"],"/scripts/rebuild/features/reader/virtual-render-stability.mjs":[2345,"dde979d8261d1d29d5c64b9935c344d5e2a3c7be1b8c6b1c8ddb6877dbeeda56"],"/scripts/rebuild/features/reader/virtual-render-window.mjs":[4224,"fb168acc39d2727622f1c603b1c841b042f206ff3c19444f33f1e2d94473e695"],"/scripts/rebuild/features/reader/virtual-row-index-utils.mjs":[3404,"d258fcfa8940d48cb936951afac5fec5ebceaa7302362fbfe02f1639920013ce"],"/scripts/rebuild/features/reader/virtual-row-measurement.mjs":[5838,"d0bfab497c43139dadf5281e0ad580312ac0ad7fd5bc455f96fea8e8eaeaf4e4"],"/scripts/rebuild/features/reader/virtual-row-renderer.mjs":[12799,"c08ba4ba202fc04886d5f1c76c85fc2e649fa53e6b5924ade0cedbf8c283c960"],"/scripts/rebuild/features/reader/virtual-row-signature.mjs":[1889,"aa1f608a887df57adbab3de3dfe9ea2bb9f0485c577d7d7496302917f89a9140"],"/scripts/rebuild/features/reader/virtual-scroll-stability.mjs":[6089,"32a3eaa7cc88133e6fe621085d689b0d2ca7c4feda3180ee3b3c73b53a02b529"],"/scripts/rebuild/features/reader/virtual-target-resolution.mjs":[5500,"ca60e173f0f586945eac0a977f2210156b6a0f375d2bd7eab3d28dd78892a63a"],"/scripts/rebuild/features/reader/virtual-viewport-controller.mjs":[26161,"ff75d8cd5d4c1f19c989d73fb81a40b457ed02da2e619d94b7392f9ddf9979c5"],"/scripts/rebuild/features/reader/virtual-viewport-progress-diagnostics.mjs":[12980,"ebeaba38d4f0e6178bf0feb8170df5abffb26c9f7bfe7b864e287b8193e34c4e"],"/scripts/rebuild/features/reader/virtual-window-range-stability.mjs":[2884,"95904497cde54ef190d0b6ded4cd3a73c6e112cf7733be3180c7cc2ae8827d7c"],"/scripts/rebuild/features/recovery/action-button-layout.mjs":[7090,"6d53a848d5793f4347cf457911ccf92a4383944cb2bde5151d2d428b51388ce3"],"/scripts/rebuild/features/recovery/action-ui.mjs":[748,"682951d3d98fcba02161b55d48413e33dc4a7ce2564e33ac811f6694d0ea5bd6"],"/scripts/rebuild/features/recovery/button-wiring.mjs":[1090,"c0b453fb56aa323c9a8faccf8cdea009113f97ef31844918bce9862d5587da6c"],"/scripts/rebuild/features/recovery/cache-actions.mjs":[25886,"9c10bc1d07f66d5410e8f8d5c4803de049c87380e623d83fd08163e6a112f5ad"],"/scripts/rebuild/features/recovery/cache-diagnostics.mjs":[9741,"d9686c22390765805f00c7101c35e647fe0a91513c6525344ed45d8fdb0b96d5"],"/scripts/rebuild/features/recovery/cache-management-panel-actions.mjs":[1601,"b7aeec4c0d68f3a3c62514c2f6ecfb69859110b8f72fe58718162ac5d1509f4c"],"/scripts/rebuild/features/recovery/cache-management-panel.mjs":[6011,"a5745579f696459b621e32b76230409ae5dfa93288cdbda348cfcc7066a17828"],"/scripts/rebuild/features/recovery/diagnostics-panel.mjs":[5171,"22b4ad1f66c3b44e64239d3b1b303c7dcf02549807c13bdf52585f92b8f7984b"],"/scripts/rebuild/features/recovery/dom-smoke-markers.mjs":[3687,"6d8f697f0c8b406e407f2357dc40c52cc2d99d21683243ade1b855fe3d581417"],"/scripts/rebuild/features/recovery/dom-smoke-panel-renderer.mjs":[3138,"8cd0c16a265805ddac1c4c71707d341af1b5fc7ae0f7f1339eefbc38202bc7a7"],"/scripts/rebuild/features/recovery/dom-smoke-panel.mjs":[299,"5727910967477d12f9b66201c9e8020775076dcdbe9897c2a2d15345bbc6b058"],"/scripts/rebuild/features/recovery/export-utils.mjs":[3147,"51aff164ae943d18df2f26fb356dd1b4001b61670bc110f29be0b03f33a0fb01"],"/scripts/rebuild/features/recovery/import-actions.mjs":[8634,"aa488fd6d87252f0d81709a5bc4f0b4a1d7b30c8aa5b956d75e8175146461e12"],"/scripts/rebuild/features/recovery/import-scope-panel.mjs":[3229,"085b9ad34f3a5d9bc76086a324f7f8ffc8b8f048bf3c710c182abb6062429159"],"/scripts/rebuild/features/recovery/import-writeback.mjs":[1272,"8cca806b472fdac1da034963a4692468ddeaaffe9343323893b1602a8661df3a"],"/scripts/rebuild/features/recovery/local-maintenance-actions.mjs":[4524,"baa489a295930054f667ecea29d55c748e5cd1224dbc1aceb625608ea7db6459"],"/scripts/rebuild/features/recovery/modal-layer.mjs":[609,"e49eb7877251a558f752aff77383802fabd45747dfaefe6abad6ebbdaaa56df6"],"/scripts/rebuild/features/recovery/navigation.mjs":[4410,"b077941261fdd9c593f48d3c97e9b3cb76cce6dcce9fb1b9cea7cf7117268033"],"/scripts/rebuild/features/recovery/orchestration.mjs":[6251,"33d31f6d93718e8330c42a20ea9ff231d0dc0bbe11bc29db0db2e32dd2068d27"],"/scripts/rebuild/features/recovery/policy-checklist-panel.mjs":[2176,"81309e2db043c021039b1389cb667af8eecaa776b1e8806f17fe6a5162988177"],"/scripts/rebuild/features/recovery/recovery-format.mjs":[1713,"7d8a4b1bde68d24ef776f5ec48785c173a88bbdc14dc2dc05e5d517f2ef1caf8"],"/scripts/rebuild/features/recovery/runtime.mjs":[10879,"601835d0e95ad2f27462cf1c3abac16eeb25babf4fd3b117262f17a07bf6cf8c"],"/scripts/rebuild/features/recovery/search-actions.mjs":[5288,"b31bff2a9c16b78f6c939fb7fc2a8822360d20fd244e72baad7623f7bcb88918"],"/scripts/rebuild/features/recovery/search-coverage-modal-actions.mjs":[1079,"3c8ac264aaf1964090adb4880b6826d13a0f06370b1f316d5c4194a8b93b3132"],"/scripts/rebuild/features/recovery/search-coverage-modal-renderers.mjs":[3643,"d68168dae542c0f34a897af4b0e3ad7d5ca8c2922e83e8e9f679b5c1ff3218e9"],"/scripts/rebuild/features/recovery/search-diagnostics-copy-payload.mjs":[1397,"b6d42d1fc5e470dd9ac6de148bde42f7d50cb8784f59ea4919805ced4e7d92fa"],"/scripts/rebuild/features/recovery/search-diagnostics.mjs":[8217,"0a9271b8e972556a93b923731f7ddd4579837bb0940d35b1536cf63186a28501"],"/scripts/rebuild/features/recovery/search-panel-actions.mjs":[1915,"708b2ee81f7423395d45fd461b19894b80213f409a6acb3591e69ad3ba0baf18"],"/scripts/rebuild/features/recovery/search-panel-renderers.mjs":[1489,"f7754c2302d4c02a75f3e09b5232e2a854f11ef83e81acfa38c27b020a45d6a2"],"/scripts/rebuild/features/recovery/search-panel.mjs":[5347,"72fafcbdc717b9d9129a200fc823023cf733cc257e0cef24ecbc2306d850bfde"],"/scripts/rebuild/features/recovery/snapshot-export.mjs":[3811,"87d6e0b79cff959b37e3a3a8946693fc5795709632c29e0d1c9a2c29c561c05a"],"/scripts/rebuild/features/recovery/summary-panel.mjs":[7280,"83d80082dc11a578c3f687c2e744a1f1f18d3ea1247bb3d651b5882f0eb804ca"],"/scripts/rebuild/features/recovery/sync-devtools-bridges.mjs":[4258,"8e0eb467e6e4fc903fa627a21a6f681d664daf77205a1c1f5d76912177e3d166"],"/scripts/rebuild/features/search.mjs":[36779,"7cd0ae4bccebf787208208fbe68711e473ca2d9ca6e9408b76fb2a65e56172b7"],"/scripts/rebuild/features/search/announcement-formatters.mjs":[1083,"01518374150d145192cea5cd959888cafe0b0c39f5fc584bde69c516a0facc03"],"/scripts/rebuild/features/search/coverage-summary.mjs":[2321,"0e1b60dd3d030a1153c07a3db5011e9dbdb5ba74199c853f923cabe30ed982ef"],"/scripts/rebuild/features/search/filter-controls.mjs":[4611,"354164f84f248f17eab9453ab096e11af9e94febaff5ed4b3764bcbc7f4bed79"],"/scripts/rebuild/features/search/filter-summary.mjs":[3309,"a9c6a36843342b13452f10d76dc26b698f6e070e58d57df98acc72c337a09c40"],"/scripts/rebuild/features/search/foreground-gate.mjs":[1595,"ec9290f2ed122e34f808962654e34dceb8968aefe7c6d4fb4d966f1725d321c8"],"/scripts/rebuild/features/search/jump-info.mjs":[1506,"fb4f654cc133936fde58e30cd262e4c065290a2a881838b61378960f33f7a51f"],"/scripts/rebuild/features/search/jump-status.mjs":[3646,"0c6ae77f9d7daa1c41cbe45763e4b08b9235b6b938e0deceadfc4ca34ed88f9f"],"/scripts/rebuild/features/search/live-dom-diagnostics-snapshot.mjs":[3953,"b0d954f3f810cb8b67107a1f0401a22c4613b46def61248bf49ac023beccfe96"],"/scripts/rebuild/features/search/matcher.mjs":[62411,"dc76874eae0f3a5dae56f81e3021af3fc70f575d1c51a3c56701cf8c1136bb93"],"/scripts/rebuild/features/search/navigation-ui.mjs":[818,"55a5c810b1d5d87feb809ff9002e8ba134b97ef6f1ff200da917fae501d9c461"],"/scripts/rebuild/features/search/remocon-ui.mjs":[6007,"a21b086b20cec7b9c09ea19903f30c1895367d9b04bc574e383d10dd2698bd5e"],"/scripts/rebuild/features/search/result-labels.mjs":[554,"6896716cc88b178c68ceaf89c51d2a5ade6e3244b749e6f153606e444bddd07e"],"/scripts/rebuild/features/search/results-view.mjs":[19141,"8992a28c1ecb2b586b647f1fd7593ac7495af8d6cbf61f37aab0a02af9f048fc"],"/scripts/rebuild/features/search/retry-actions.mjs":[3783,"9e0d025dd0b82d1a7de072d4f27049697641f1b9f3b5e486bb66594218b1ab77"],"/scripts/rebuild/features/search/retry-dispatcher.mjs":[802,"9eb68b9fdd7a906e3f6089366fc9fe51518536dd4269eef42a973eba71b87635"],"/scripts/rebuild/features/search/run-actions.mjs":[2918,"e2999d6fd591131a62f813459bdeb6951a554bf6eb9ce0ed67013eb00a4ae26a"],"/scripts/rebuild/features/search/search-performance-profile.mjs":[16936,"e28865deb8c0c7c48369b2402794b7cc9ac0612423f9ade6c4f6112c2a42da47"],"/scripts/rebuild/features/search/search-worker.js":[3648,"a5bb66050227d9c436c311aeb60347345942385e184253de81f384456a62a376"],"/scripts/rebuild/features/search/session-reset.mjs":[1906,"333c5db3ad54cf4d8a54cdfb475f084b07c366cf8a0a37b05880c28fc1b41811"],"/scripts/rebuild/features/search/session-runtime.mjs":[2736,"eef6cbf2c1ae8376db768afd9330ebf62a518aaaa82464b6faa3feb62536c290"],"/scripts/rebuild/features/search/status-detail-rows.mjs":[9358,"8aaa0f7b219df242dc34e8accd633306ed8038be629a52a6f8d7b130c62609e4"],"/scripts/rebuild/features/search/status-formatters.mjs":[2245,"2ee209ec40a6ac584c415251b97d306e72e8ec16fb9d2ee91977a6a41f42ac80"],"/scripts/rebuild/features/search/status-panel.mjs":[5454,"caa06c22b9e92e6411a7bcdb817a89371325bfce350a89c0e401dbfe55168756"],"/scripts/rebuild/features/settings/appearance-runtime.mjs":[9405,"8797f4ec17be9ab99d1a5468cda8dad25d752880e5d4ef5c062cc5870328607d"],"/scripts/rebuild/features/settings/appearance.mjs":[16336,"43f53b6d07f2eabd418e0692c10f80e8a4556c323ae79a7949698fac30c5ba96"],"/scripts/rebuild/features/settings/binding-controls.mjs":[2514,"a3a5cd29b6a2f36688e36aff04f364c901a5f3b1629acad0eaadf39f4741e1aa"],"/scripts/rebuild/features/settings/brand-labels.mjs":[30235,"eaf4e5a8be5c61f1ab6a7c6586b74ec35db10320d045d7f8c19046935d3b895a"],"/scripts/rebuild/features/settings/clock-format.mjs":[2056,"4c54d4072282377832af0f6ed1bca8ce45e8d85da8351e5740c499dce1e2d40d"],"/scripts/rebuild/features/settings/control-dom-utils.mjs":[1558,"3d5772231a0c19d9777ed227bad66736892d205b6f86a602862916e38b2dcd4f"],"/scripts/rebuild/features/settings/controls.mjs":[25098,"eb5a128de9f22f9f7e4e61793c65e6f1d9d786b0aa00246970661c2c3addc2dd"],"/scripts/rebuild/features/settings/custom-css-runtime.mjs":[2028,"fee518660e9cb28855fbb5b7e7c81bb3a54ed38f72130df871d225f7d671457d"],"/scripts/rebuild/features/settings/custom-css-utils.mjs":[5198,"d5077579843114a7752075416669b1c578d7b845427e05b0f7fdfa66a73c3050"],"/scripts/rebuild/features/settings/custom-css.mjs":[13041,"dd2c3d99b52c5d1f12c98e5faecb38920e609f247aeb55bee17f6d4ffc35f3b5"],"/scripts/rebuild/features/settings/data-tools.mjs":[19658,"3bbec3b7f1937d6238bf4b07c73ad6eed64805944ba9f974fe165fda8938f53c"],"/scripts/rebuild/features/settings/editor-confirmations.mjs":[742,"9f02e57ede9db32826aea7f4abb7a2e68c9ba82f208aeed34bff9c0b9d5e28f3"],"/scripts/rebuild/features/settings/font-choice-card.mjs":[3091,"5030bab28c74f7e36923078619cd31bdf35347cd2749da1539024a2c46c2e9b9"],"/scripts/rebuild/features/settings/font-face-registry.mjs":[3820,"412c2e9afb723d8c3023dec298342602653c6e8e01980f79063a3d2eddd55c5a"],"/scripts/rebuild/features/settings/font-list-request.mjs":[1418,"ecc07282f65550519fe8d6434f73631fc7f82e7020f05bba7e8f5edd3eba5153"],"/scripts/rebuild/features/settings/font-resources.mjs":[5391,"1f71176d8f6008013a1f4f5e16cfd35c36c27e898bff351c9a322a3bc3dddaa2"],"/scripts/rebuild/features/settings/font-upload-results.mjs":[2120,"6565eba3faeb77153e46e9624649f70848a88cc19236684c53c4913d3a1c4bdc"],"/scripts/rebuild/features/settings/fonts.mjs":[14969,"f857a8ffcabc0298d7b414903cbe6cb5243b4ef3dec5d91a76663f2d434fcb8b"],"/scripts/rebuild/features/settings/functional-labels.mjs":[368,"4ea9d7a53bfcae6d71771d920194328cfe2b6c51bbc9bc4f508a8fe838d4ba0f"],"/scripts/rebuild/features/settings/functional-runtime.mjs":[4552,"8201e5cd991d4272d1cab83e6be883441b9c6cefe990503c86877bfdcad87883"],"/scripts/rebuild/features/settings/gamepad-chords.mjs":[3977,"9c7f263f5b5ec5496b28a175c6ab06b406799a098644f9198452a62fc694eb42"],"/scripts/rebuild/features/settings/gamepad-model.mjs":[9737,"3d4f6f0970d67bcf3bf5516b6d5e6eb6bcdb7514a868f4b6d08221d06f16a86b"],"/scripts/rebuild/features/settings/gamepad-settings.mjs":[13443,"70dcdb4ba0e37f37be7cfd796c0b159de26758d9d761c633e5c04be60a7460ff"],"/scripts/rebuild/features/settings/keyboard-presets.mjs":[1408,"9332c2ee23a49304d18b2e05573d850c976ec01031d494eeae8f8a82a6ac7beb"],"/scripts/rebuild/features/settings/library-virtual-status.mjs":[14574,"6d7e678f1ec9b751bb2e0093195629e359fd299e231c70e47d962e574aa2c540"],"/scripts/rebuild/features/settings/local-capabilities.mjs":[1578,"a6d71707018485609ffa653fe15bd17b2f8c1a783a41e2f55c3233da6c0ed8c1"],"/scripts/rebuild/features/settings/manual-diagnostics-controls.mjs":[7434,"f3add70c967ef7b2eb21198486bdc6454f46f9907906124919e8c3b41efe920d"],"/scripts/rebuild/features/settings/opds-token.mjs":[3954,"88138abb64679e6c17f62b9ee49ca94668fa00992aec3a38ccdbbca74560808e"],"/scripts/rebuild/features/settings/preprocess-summary.mjs":[1850,"fac2fcb9019460ef78844b1288d08a90872ce6e4199be194da0d36182038af0f"],"/scripts/rebuild/features/settings/preprocess.mjs":[21096,"b6f35726b86ba550d492589fa14674cc979fd3f07c30c66861a309d8b437f50a"],"/scripts/rebuild/features/settings/reader-settings-scope.mjs":[2845,"85c7a415c4c182bc8809e44fd9c0395116495198a9d849d2b54d182dd1b8b5ab"],"/scripts/rebuild/features/settings/recording-state.mjs":[480,"35d2aa48d633447c744224972b08243382be782342d714a0890164eec13d77cc"],"/scripts/rebuild/features/settings/safe-area-constants.mjs":[1119,"8b2e86d8880cbf6e6743c0fd134d163fe3fccfc3b4a965a607e002d24e8dbe0d"],"/scripts/rebuild/features/settings/safe-area-context-labels.mjs":[1002,"5b7c42bfcbc37d3ad521e19e7975c48d0c13f50cd32bcc701170252db0b4e425"],"/scripts/rebuild/features/settings/safe-area-context.mjs":[3841,"cbeb2364f9bdf06a3339768faba853c21a76dbf616f987d7042901b74d4544b0"],"/scripts/rebuild/features/settings/safe-area-controls.mjs":[1308,"f1c59447c93c1c0ee935a208ec8b473193fbd99f42dca3e30fd306a2d9ca6565"],"/scripts/rebuild/features/settings/safe-area-debug-formatters.mjs":[3723,"387f4cbe800540e6a01d6c60d0ede572060e9e5e0af1d4db3c0e6c1e30362e03"],"/scripts/rebuild/features/settings/safe-area-debug.mjs":[1348,"85947fce8ddf762865d4cc5e10fdaebae316d9500ca90cb17a951513c05bd430"],"/scripts/rebuild/features/settings/safe-area-labels.mjs":[581,"76a962d5c32f7b1355215f580ed1f6d8d7b7670d75c573480540c02539b2b465"],"/scripts/rebuild/features/settings/safe-area-profile-actions.mjs":[6257,"b5cf39f372c95f524b4a398fc9e3ae0db78ba78b7e196748202f9d81ae7ade80"],"/scripts/rebuild/features/settings/safe-area-profile-labels.mjs":[1530,"0a331e89fc0990475f8430b6cd4e13923f912cc0d683cf8758a89680f4f69d5e"],"/scripts/rebuild/features/settings/safe-area-profile-prompt.mjs":[1645,"3bbf80d6722f3732e72a3e7321f0ea97a58830adf3ec5ad9148e79666079e904"],"/scripts/rebuild/features/settings/safe-area-profiles.mjs":[820,"753603005b73d9dc2c6282f6c5388ad0ed06f4cb9bad44320e1e6c9668ffd5de"],"/scripts/rebuild/features/settings/safe-area-slot-layout.mjs":[2853,"4c540c3e45139156c87b93c0b1a6d2aab8012f2b159894ba24b3a422a0186647"],"/scripts/rebuild/features/settings/safe-area-template-factory.mjs":[1923,"d37d17334e187da8af5f32b653bc0a2d56c0abe84ed5ca9b7a5b4d75eee6ec39"],"/scripts/rebuild/features/settings/safe-area-template-labels.mjs":[990,"a3365bea545d81a64edf10c235bd380953284b60a1869f3527c508eaa5757511"],"/scripts/rebuild/features/settings/sharing-status.mjs":[4320,"ce688595606e240c4e8bbcc726f2fc066fd9298b3e2d1db4b785b8bb68df79cd"],"/scripts/rebuild/features/settings/shortcut-match.mjs":[897,"f64e047be63e740d16c17427d22699f0549b003703c8125618e132f5db9dcf72"],"/scripts/rebuild/features/settings/shortcut-model.mjs":[8786,"09613c3f120bddc85aa5d67d65f7067b71caae0c59f69ecb1bf1e9a09b9daaec"],"/scripts/rebuild/features/settings/shortcuts.mjs":[22004,"efb107d1cf425376e192335e0b53bd049ed716e934667619b1d9de9e82237d81"],"/scripts/rebuild/features/settings/site-language-en-full.mjs":[459591,"1d046cd0c86507c517410702e484d89faa39fb74d43f28614f0dbc5a725dcc16"],"/scripts/rebuild/features/settings/site-language-en-slots.mjs":[34230,"afbf40483da5740cedd46afd307e851d78990024b6ec6268594076e87d46d0c6"],"/scripts/rebuild/features/settings/site-language-en.mjs":[116481,"e8431d4ef5031cb50ef1b3102512e5c0be705664badb75143a0ef71c46114c37"],"/scripts/rebuild/features/settings/site-language-messages.mjs":[3168,"73cdd3785a8cd801099ee8fc6854e9a9300037ed3e0bf7c73f91b853b61bb979"],"/scripts/rebuild/features/settings/site-language-runtime.mjs":[34548,"6c189427da7dabd3fbe76c8614f63c1793e49d611465eea33ef76670e88dffa9"],"/scripts/rebuild/features/settings/site-language.mjs":[17634,"6f20cac510959e58a2e3a18a3496f14c7ba207c02f9b7535dd4c2c8bfd6643db"],"/scripts/rebuild/features/settings/tab-switching.mjs":[7861,"eea1f6b250be5597421df00c4cd59a16f63809fe76094f4b58a8c3a62632b83f"],"/scripts/rebuild/features/settings/theme-color-utils.mjs":[2072,"cc6571bcaa987c2a5773eb8b7fc38462fbc2798df141552a734d81ddc1001e27"],"/scripts/rebuild/features/settings/theme-editor.mjs":[20739,"f156aec434df07eaa75c9f73dcccbf289fe25daba989ecb78bbc178203aae398"],"/scripts/rebuild/features/settings/theme-file-utils.mjs":[1746,"4bca9144d3461645838a8fbf917247fff55c5e6222144e2fd99002f8a5e2ddef"],"/scripts/rebuild/features/settings/theme-presets.mjs":[4447,"9678669b1d7c9cd459d3b0b7532ed6927a6c528d2add9874f92b78c08496c3ad"],"/scripts/rebuild/features/settings/ui-font-modal.mjs":[8794,"f93b97bdae23cf25bce3615aeae1b5e043b7fe601e788ce6ec9fe0378c854e1b"],"/scripts/rebuild/features/settings/ui-fonts.mjs":[4808,"8ab18725800ea4fb3ecfbc293cee59970163e69aa626dc695d63ad8252d5e114"],"/scripts/rebuild/features/sync-devtools.mjs":[10123,"2be69cd7d0ab3a4d60e7f556e005717ab43781934acd99f99b052906199a62a3"],"/scripts/rebuild/features/sync/book-changes-pending.mjs":[5408,"de5134cde841ece84095b4157ca6225898bebb963bdfc37b8e31dc53576526ac"],"/scripts/rebuild/features/sync/device-management.mjs":[24228,"2351da480242f458a7c21bd556e954ae34b627305cae0c7e1e999b6889681da3"],"/scripts/rebuild/features/sync/device-preference-pending.mjs":[3212,"2914ce0ebbb70fdbb5b9aba470bf01456e14a51e31bbd7e1cc18323c0e32c2a5"],"/scripts/rebuild/features/sync/device-state-write.mjs":[4258,"6960d1e0154c07dea50a44f1be981d4bf295c748cf04c2f7ed4841a95cb7fa87"],"/scripts/rebuild/features/sync/offline-conflict-controls.mjs":[7751,"edc3f5adef601f2d66f25c3c60a02a4cbaa310362481a151e476b916a8f9200b"],"/scripts/rebuild/features/sync/periodic-device-sync.mjs":[11912,"64f4a0342b4c7ab6f6b6da45199e236b4e36d27a5d09de764196c687e91e8dc8"],"/scripts/rebuild/features/sync/periodic-state-push.mjs":[7119,"505961102282ef0f29c646bf5dec53b854640289a0408b292895bea0aa814803"],"/scripts/rebuild/features/sync/preference-change-sync.mjs":[6536,"c70e28cd282858042d0ff471c2efa72b2b3376b0ef4703b73de86b23ea9119bb"],"/scripts/rebuild/features/sync/preference-sync-pending.mjs":[5545,"b22be7419094e573aebab5bbc9d2ee67eeacbedac64d06b4169994ca5a45230e"],"/scripts/rebuild/features/sync/progress-freshness-merge.mjs":[5002,"128daff2b914c59f2c32e0ecc4936ef2f3560961771d074d966cdd57c3b8338b"],"/scripts/rebuild/features/sync/recent-open-pending.mjs":[2380,"916c59cd7da1324f6b009956655b006123af6b53629406faa26824af12fdb7e6"],"/scripts/rebuild/features/sync/remote-resume.mjs":[3146,"898f128361731d08b5b79750c9eaf86687813046c522847cb3253f50abc16304"],"/scripts/rebuild/features/sync/server-state-hydration.mjs":[13900,"570808eb27c0015f5279e2d41fa00778823ca687759e47441ae9330ef338a694"],"/scripts/rebuild/features/sync/settings-sharing-migration.mjs":[1992,"fdf4168913a9a556a9b7efcfe0bb8ccc8c420df34a7edf199be93e2fc25bad85"],"/scripts/rebuild/features/sync/settings-sharing-policy.mjs":[2454,"a663c94c614eea5ba1bee9496a80f16abd7aa6765ad6deff5a3250cc18adfd1e"],"/scripts/rebuild/features/sync/settings-sync-toggle.mjs":[2808,"59e168cfdb0552e3e71e3dce5a7c5d3ff48d02d8bf413ebfa53c861a76b317e7"],"/scripts/rebuild/features/sync/shared-content-sync-pending.mjs":[3113,"bcd74245c22a8c4e950e6d80d1f05343d138bd16e0e893a4ac8713f6e05519c7"],"/scripts/rebuild/features/sync/shared-state-write.mjs":[10775,"4dc1146d12638ac12d17191efa31d80f5944de6ab9bc4c89f7d0e8f3c0a55f63"],"/scripts/rebuild/features/sync/sync-context.mjs":[846,"7ca43a41a4b84f4d3e652656d17be59e90289797325c8eb74b6fed9d6d1bd863"],"/scripts/rebuild/features/sync/sync-formatters.mjs":[1363,"d28d61e58880c3f23dea9efc5bbda36281514380e3ecd81c8033705e665c52bc"],"/scripts/rebuild/features/sync/sync-result.mjs":[536,"4c23bd50e214b663ef64422b9233063176c95eb5d752113682500730bb57a2be"],"/scripts/rebuild/features/sync/sync-write-retry-policy.mjs":[6765,"a44c289fd792be79a98e5ac6e97d49f1de7da2e85de3efc996d01944ffe8bb40"],"/scripts/rebuild/features/theme-settings.mjs":[2177,"d5094f5f583c4a81a0a39042dcbc1454b0e4a5733f9979f15066a7411a30ef61"],"/scripts/rebuild/features/txt-batch-download.mjs":[17237,"ec2b37f2a589a1e94e42c79f6665aabe1f2a4e22ee78f81c77f90c68b00a84a6"],"/scripts/rebuild/features/txt-batch-stream.mjs":[6409,"6329440824f0a4dc259ddf374377a3ab86499d452c6aeab7f58cdb09e2e1644f"],"/scripts/rebuild/features/txt-download.mjs":[12826,"f21aeb8c7eb8b1baf599d3b6ee7f869ada1d2597fa76cad251fd06865b72a5fa"],"/scripts/rebuild/features/ui.mjs":[48329,"3f669c6efe4a97db635fe8111b1f69b6a822310411421d91ab19728b34c155e1"],"/scripts/rebuild/features/ui/dialog-prompts.mjs":[8353,"475ef21993bf4f058895bb9badb83fe0bb45a88c4ea470482d70322bef70588d"],"/scripts/rebuild/features/ui/elements.mjs":[14147,"0ca6640070a1ce96ee6d05a475a4dce69fc32643fea08d29da345a77eeb126fc"],"/scripts/rebuild/features/ui/file-result-list.mjs":[3827,"22e6943023b62e8fbfa3117c45818885655f4ac92995cc041e52160a8b09c60b"],"/scripts/rebuild/features/ui/focus-navigation.mjs":[4268,"570ebb71ff93d130d044e85a4e6f21eb1fe4435f5b8e4ac1063a97f27a547469"],"/scripts/rebuild/features/ui/library-adult-tag-controls.mjs":[8518,"5401bd05b7da4d24b8603bae40df10a740fc8a4cba3fe71293e2879a535b8ff5"],"/scripts/rebuild/features/ui/library-refresh-controls.mjs":[4307,"c953d7f92f7c7b6c50667af0f0d10bc21f334396ac13c8ac0e09269025258005"],"/scripts/rebuild/features/ui/mobile-sheet-state.mjs":[2616,"d238f4f1d8e58ec204ae7b8756a17a85b66d8b02024522e926674e9a632310a5"],"/scripts/rebuild/features/ui/modal-focus-manager.mjs":[6382,"f1c8ca5f68bf50265a81015a6ad99c356ae2f60bd6ee1789bda3e82e1b3a5448"],"/scripts/rebuild/features/ui/notifications.mjs":[18259,"8cd8c51c24b81252d252251d3b58204ef90b4bfa7661f8b743b5e3011c7e0951"],"/scripts/rebuild/features/ui/viewport-fit.mjs":[20516,"e9820b939157d27984d9c83112c4b6a9d25094f81ca4290f72be9c51531cc89f"],"/scripts/rebuild/library-page.mjs":[1384,"851739e7e24794584cf27a237eab1fe4f3dd6f802e346b24bfd9a4546fe08d12"],"/scripts/rebuild/local/book-data.mjs":[12583,"0ed85469628ffe6a9d2f9944b02ad31848dd4b471ffd3d12ba9a2bb7f0faa9e3"],"/scripts/rebuild/local/book-presentation.mjs":[11220,"c203fe9a0024e9328f4cf2defa726b4c2a6a8c201535b711f62629e22a1b0d7c"],"/scripts/rebuild/local/catalog.mjs":[13171,"f352b39af2fc518ce505c9ef2b4a0412f1446553617518fa755e2ef916a60ff1"],"/scripts/rebuild/local/cbz-import.mjs":[6808,"f6a8cc5167937a6bf3f62ba1e3a3c298d85e6ee455dc90850a671f60c80f8d4f"],"/scripts/rebuild/local/chapter-parser.mjs":[10103,"4c9e286a5398605a460bbc1eef34609cff7bcd620fe8ca011afd85447d81e227"],"/scripts/rebuild/local/control-layout-bridge.mjs":[6329,"923c85c167d1558b6d2aa9223dc4e852f6e90b3bdcafe7d7240f45daee8817c9"],"/scripts/rebuild/local/device-preferences-bridge.mjs":[6020,"e1e5e69f56d3a9fba8dd54dd6a80f254a5164e68159a7cf72dbce9a4f46e73c5"],"/scripts/rebuild/local/document-import.mjs":[13675,"ebec374e9afae0115fe69badcc450a1a9497a0497bf7f83551faccdbd4ac8b8b"],"/scripts/rebuild/local/epub-export.mjs":[2148,"a624e321c2f4eb6c2f7b3d9e4dae7e3db3882edef3f4df378db511225fd30c4a"],"/scripts/rebuild/local/epub-import.mjs":[15535,"79d4c82df427ee94881c86c1613e75351d27b3bb1214a4c107a7425537c0f481"],"/scripts/rebuild/local/epub-zip.mjs":[10592,"847214dab9ea6c0d1ff888b1837a952660ef2f86f82dfe097efc115ab60dfd2b"],"/scripts/rebuild/local/font-controls.mjs":[6312,"6066f065340b073b324ea710fda78dc667986a6421dc3bcf590199057ed42c81"],"/scripts/rebuild/local/font-preferences.mjs":[2565,"96bff670c3dee8bdf5c0543cf716fd467d6daa785170049ea8c20e67bab0bea3"],"/scripts/rebuild/local/font-runtime.mjs":[2590,"30c7c904088663bf549726fa56e5ecc1bd8fbe68414fc2eb6233cba7282d206e"],"/scripts/rebuild/local/font-store.mjs":[11609,"c5c8a1f0776157f9846f8eed2186410e925097eb92cc006dfc1708398306f79e"],"/scripts/rebuild/local/foreground-refresh.mjs":[2258,"f67fd000e9c2f0dbb538655c77a371c479b2d2ec6864e377d794eb5417660c0d"],"/scripts/rebuild/local/illustrated-import.mjs":[4141,"25b0c34d31e78025fe7047cfebdf299f8c31247e60447eda5e5d931aeaa4f153"],"/scripts/rebuild/local/illustrated-preset-sync.mjs":[2746,"ae1f2f7c1abe4de33d08ab4faff8ebc18c9e6682d144233c7c544318e5d71a4d"],"/scripts/rebuild/local/import-batch.mjs":[10019,"b9538a668ae572842e7502799cd0ab0749718e27ccde2337a3c49e2c858a89ce"],"/scripts/rebuild/local/import-dialog.mjs":[28128,"a35cc9c2f2a4f82a35f8b1d5217a892494029e366c348ecc98ab45f7af1a77b5"],"/scripts/rebuild/local/input-preferences-runtime.mjs":[3688,"3c6262d3011f3168ada7a674a6930f31099e892d38e939f79db3c8713f38b8ea"],"/scripts/rebuild/local/language-catalog.mjs":[1949,"9807a0e79bf9fffad4f66a7a9d2268afb234e0570df92318a37ab9ae8efd7944"],"/scripts/rebuild/local/library-api.mjs":[24423,"ed1ccc2b41e208b3bee966daa83be0df1487a8fdde324f44d7864c295c87e00c"],"/scripts/rebuild/local/library-backup.mjs":[18177,"007191d3ab537e2f62f584e60d4226e2d466485b4d9bec0b56974e59e446694f"],"/scripts/rebuild/local/library-layout.mjs":[3586,"6b86ad6e7c21d63a85a70cf7d208b49f1fa284bde74c21bfe7cea39054636f8f"],"/scripts/rebuild/local/library-page.mjs":[43685,"c4f1c248843593c43f1bf1431cdcf8d575e9a30ef9f903d3c3ae5d406561ffc0"],"/scripts/rebuild/local/library-shell-entry.mjs":[1339,"3c131dc3e7e6d546d030fd179fcc56ed1d49ca73fe64bbb50a6450a5deeaeff8"],"/scripts/rebuild/local/library-shell.mjs":[5149,"14c3fbca14108c9d78d1559e14d7d6bf8809b391ce9753aba1c8c14512a9583e"],"/scripts/rebuild/local/library-store.mjs":[97292,"b9979c0db89e480c3183b86ed1b919cbed89fe38e299ade6ba10e2935557b294"],"/scripts/rebuild/local/library-tools.mjs":[8454,"4762f671294859c5207693e6d0907320d384cddce45d0d77f47e967837ad8456"],"/scripts/rebuild/local/library-ui-settings.mjs":[1059,"59af3cf26df26ca8bd4747ee84b4dd4685274dd1cba7954d5f9a728de58bab1e"],"/scripts/rebuild/local/offline-conflict-decisions.mjs":[3251,"6b3650455e7f392f1728056833f487f749ff08846a02bc8879e7c4f9fd1528a4"],"/scripts/rebuild/local/read-data-cleanup.mjs":[2617,"931a78f65fad1408f78cd6bbaf887fc9807c346301834763373cab820f72c3e3"],"/scripts/rebuild/local/reader-api.mjs":[31610,"f2989aee4a93e9f65cdc991999f686c47cf64d315e8c68061a67bdd11eb48e4b"],"/scripts/rebuild/local/reader-entry.mjs":[1231,"c2fd7cce6dfed5344781432424075659952305148f7670a093ee3be9e902f688"],"/scripts/rebuild/local/segment-index.mjs":[1430,"0bd72458f5b06e0692977154298bd36c5005bd58c6826858f462c997bf05c301"],"/scripts/rebuild/local/sha256-stream.mjs":[2964,"2f4d3d327f694d0014fd0fd8ffdb7c026a6d29ec710f517428ed9b2a1f99321b"],"/scripts/rebuild/local/shared-gamepad-reconcile.mjs":[2042,"e9dac38b774c5a49c9d8fad9e49c53aa3aab12850930639feb976f09396c9575"],"/scripts/rebuild/local/storage-capacity.mjs":[2833,"61d6babd670fa659af530e0bead5452c18f7ea90af7205d14d772494db27b7e9"],"/scripts/rebuild/local/title-index.mjs":[952,"697d33d4c7954237e6b727140cf6081426a8605307336fe23b334922977a145b"],"/scripts/rebuild/local/txt-export.mjs":[3559,"00df76705e5408c00b05dde2b16631b32a671a5f19942508bde5e02256b6346d"],"/scripts/rebuild/local/txt-zip.mjs":[4615,"166139d84ca90e96d5898c8037698830bdadc5f0d7f582ce55bfd344b1e262aa"],"/scripts/rebuild/main.mjs":[23278,"ea90bb4506b7b60d452b122652db45a810124ee84b137b7501d2c61e30cee6be"],"/scripts/rebuild/metadata-page.067a769fd191.mjs":[80128,"067a769fd1916068fc980e6a234e3f17bdb91f5d21d30221be9b1436990fdba9"],"/scripts/rebuild/metadata-page.mjs":[80102,"a668493a4e5d77aceaca9bef9cf8b5d1cf1795d497c1c8083435cb38ac8cc2a1"],"/scripts/rebuild/mobile.mjs":[1220,"420b9c2f9f9014642b10fc5a481b2c272edcd1a16ed9bbab02db83f9c75d73d6"],"/scripts/rebuild/shared/comic-source-types.mjs":[8153,"62a807153892a4c531ead68f478ef4fe2882042174213361727f3ef9adc64c89"],"/scripts/rebuild/shared/document-source-types.mjs":[682,"e32cf4b29f7cb3bcc348abb7aae0e5844e5b1fa411be8ec13fcc36e7d5aba958"],"/scripts/rebuild/shared/illustrated-preset-rules.mjs":[9650,"f5299cff00cd7b5d15e0a277675957dc6991ac92322efe23b22d60f38ec6540e"],"/scripts/rebuild/shared/library-identifiers.mjs":[395,"4e35b258b35fe9c8b7c63b419a8e37128f769e16f029b170e30581a408c2e602"],"/scripts/rebuild/shared/prune-novel-progress.mjs":[1119,"ce12b57c6357fb1da981339b59daf7b229cfcf5a5b252077e43e905a073d93df"],"/scripts/rebuild/shared/read-data-cleanup.mjs":[4714,"4579baed1f1e7f5f61dd076994c1601b9caa1b3c78178b003e6c6a02c610d838"],"/scripts/rebuild/shared/shelf-card-wire.mjs":[2749,"579d556d1ffaa1d61c7e9f0d513fc642bce2e8d8322b4681e7898f75003ef185"],"/scripts/rebuild/site.mjs":[1210,"db0d3174837d6a9dd4d9317803ab083fa21d831f972605759fd96c134d1cc0d9"],"/scripts/rebuild/state/app-state.mjs":[34519,"f2f12359b23f8cd2e27e26aa4ae7f401563f7fc1921c2a8145324a400a91d6bc"],"/scripts/rebuild/state/preferences.mjs":[12450,"dd4a40ecf10bb76847d853cdb7ba5de24f5ccf9629beccc14acf67f3554c36f1"],"/scripts/rebuild/vendor/book-markup.mjs":[227701,"b00b2d0ea58496865ccc932bb90d2ea868d138a3af1fbb90f6afdaf71dc9d176"],"/scripts/rebuild/version.mjs":[207,"ba0bb338ebe405d63f7619061c8f4b63e0111de598f5e0cdfa5c390a2a2595ca"],"/scripts/scroll-to-top.js":[11443,"2ddadb21c8030cb1e77c9689d99d481992ecd562b319bba33ec1fd64a66088a8"],"/scripts/server-connection-status.js":[7989,"515c84e59c0e4aee4c24f34f1da2c89964cfe22f4bbc7c08cd3b645e58e59d19"],"/scripts/server-restart-client.mjs":[5967,"b355c099416eafa43b5098cecf9bb5595e3ca7222a114ce6c3be74d7b15d28f0"],"/scripts/standalone-language-ja.mjs":[3735,"a79ecdc53cc163a4de62ff20450dd76a72c643dd2e8e6e6279f98794f366faa7"],"/scripts/standalone-language-zh.mjs":[6360,"207ca0049c061d29bf4f04955f9f4ea726e24d9411afb8b7f692fa2a9b0c66aa"],"/scripts/standalone-language.mjs":[3067,"c1615c8f108e13cf9b1541464e0090e4ed53868688e2d0e4d6ee6eeb4e9c1d38"],"/scripts/theme-boot.js":[7101,"87291ab79c19913d216159c3de7aa8354e5424ee3f68fa9930d4eb8bbddc2333"],"/styles/admin-metadata-v667.css":[2969,"d7b93322f2b75c51e749d9508bbe4bb14f58cf1ccc4402abce85e4c3a4f873b7"],"/styles/admin-users-v643.css":[9350,"ef3cd26f75edfa3d2cd6e49f7e54f7985ca4a6ee82f8020366aacac67fa3cda6"],"/styles/admin-users-v649.css":[8013,"c28d447e007053f88d1f500bf67f96f55622141d965a1bcdb0b5ca4a1b2ba23f"],"/styles/admin-users-v651.css":[2544,"2ffb768b21dd4c548a1738abd1a695f30ebe56b706e081bbf2d4dafae881c9ca"],"/styles/admin-users-v652.css":[4588,"523a0c5226fa900d4cc1871c523705abf807761a8c0272646e08e0ba1e0d7be5"],"/styles/admin-users-v711.css":[8590,"ec31a30203165224c7e1d48e7d5270afbc6eca2dd8b600b8bb00a5567d5a5387"],"/styles/admin-users-v745.css":[130028,"9a78f72da3d1b41710d7d41cd9af5c33f98ca7eae736e21e085c2a7eac4a4c86"],"/styles/admin-users-v746.css":[131661,"a4bb8c132b470f9e3d3a9674cdc84650cf2ef158ee94cdbe4b357570b6931e46"],"/styles/admin-users.css":[146241,"38860fab1219a2499b9d029b0b6deaa3a5a1dea0ec673290c1180e4fa2f26f6a"],"/styles/app-late-overrides.css":[10894,"80a705f17305b0fa02ed05129104046121fd603b919a30a532d4a63a2548fdab"],"/styles/app-overlay-core.css":[5940,"bd24259eacec26dc31b73deaa913c7bc3b584f4b4877e38d29ddb773a0abf91c"],"/styles/app-reader-core.css":[4263,"87bb2b86b44c3ce2734a6207e5f7622da9ebefb1307364bcfa5cd7d997b61f34"],"/styles/app-reader-fullscreen.css":[20421,"7f485b2be4a2079af8d4eca285c2ad1115fd1de0d6266e1bf52429ee5379a777"],"/styles/app.css":[100164,"b5bd6b1e69fb573f0e77261683ccf7e657976bd2eabd58bebc67444d2de35752"],"/styles/control-layout.css":[7408,"cf9cedc7f9b2d02abd909d3d13f1626aa4c2088a33a45ddb06e4e835ad2f81dd"],"/styles/deferred-ui.css":[168278,"4f770c22a7c2ac3c1cd8e16581cc37b50b91b73bb1615c3cae7a2b53aed47120"],"/styles/deferred/bookmarks.css":[2168,"59453ad4daa36a76ba1d0c0d5a469652004377217a71484e9b387dde8d12f3d8"],"/styles/deferred/common.css":[43331,"233876cf10f1c9b67945bb4bea35c6dac9df09447076c0349c6034bb62329970"],"/styles/deferred/devtools.css":[7965,"c6a8b347e386edb2bf63106094fd895cd6df2dcaea2cdc0b001b67a3f60aa5cd"],"/styles/deferred/hardware-controls.css":[5020,"4e3d23513874a89c58c4f018d07b0f230be04761023ee2274b527585d284d274"],"/styles/deferred/read-data.css":[25420,"f3ecd6dbbb39bb52408089445f9d80434a2d9699af1d8f10579da5e8dc59e5cd"],"/styles/deferred/reader-chapters.css":[5376,"726670443f8a94d5764a50b476e32b0450ed3546d20a122db5db9899ffd1bc14"],"/styles/deferred/reader-illustration-viewer.css":[1937,"2ba6f6d960eb4007ddd70c93a827a8ec19935accd3bb4e7213f153b19c15e74a"],"/styles/deferred/reader-pages.css":[6002,"69152ef422e5edc09c3f84baef2fd4b7d9ed49026b32c65966ca4d801263511c"],"/styles/deferred/search.css":[25840,"8c7b851b209184982aa254c0942d8e3d8fea7f2f31d87ea88c40cc1a6cc8d0c8"],"/styles/deferred/settings.css":[119683,"f9abdd0a2bd651c30343c9257141691f555b8a178958e20d3c54e307bf061ed0"],"/styles/deferred/txt-download.css":[2457,"c75c6f96c428c3a8466aea2fb75a980e6f4dbae01356e9b81e277196319f9733"],"/styles/dialog-layout.css":[16871,"1ebcbf9007719e42cf002f274279a017fb2f551f478b55442e15a71b8289a70a"],"/styles/entry-router.css":[2576,"eb839943ef9a2ca557426dfc4032d65b8794d502d9c9b4af96324ab22a684e59"],"/styles/gamepad-navigation.css":[1120,"05e1c4d8783874bd9b5d539ca973213e5da0ae3b2ee91a0837368046a9c639af"],"/styles/library-core.css":[81635,"7c33331e42d21b8c3cf02ac0cd569f21f0177a0bd926c9fd26d00eb641907040"],"/styles/library-page.css":[95750,"dc78b85e0a050be2a3db3c14c338f915729cc1708c9849704a05add3e7068b62"],"/styles/library-shell-base.css":[35704,"80ad1bb6cb9fe5cd4b64a012916e5ee6e220d06558a65b922f1c34eed508047f"],"/styles/library-tree-paging.css":[1205,"711be7a0208f56f5864b9832e13cc9b58cfb87223e67f67543064d6f278d0375"],"/styles/library-ux-v746.css":[1452,"51a4885aacfb039df7e63aee801677a25cfe2c7a08d125cf9c9ded68932812dc"],"/styles/library-ux-v747.css":[2147,"cba5234d450ea0a166ade4b88dfc7bfeebc5f2c03ee52f9789a58ab4fbdd3c81"],"/styles/library-ux-v749.css":[14112,"e03eac4e88f2ba25dd0ec357144a5d9a3e499e26b4519e9489fc8abc4c3a0d46"],"/styles/library-ux-v751.css":[6165,"7ba130c68f16516af94d3ff51b00f172519e6a10e7fea0374e1a1a883b9ebeac"],"/styles/local-appearance.css":[611,"7bdbd696e051f175b46dabfe2d9b7932b7252f0e950c951f87f175185622fb25"],"/styles/local-library-embedded.css":[22843,"fc7ce61664590a15431adc48c394f6caae8fe6e28a8e127fd787e801892cc925"],"/styles/local-library-shell.css":[1233,"df448ad542d161666862bf3cb88fdfe6d5a784e9f210f9dd8c60b4d3b9e6c8ea"],"/styles/local-library-views.css":[11223,"ae2bf0235f69f09d332e39c58f4c03b56e0b0ceeb2f306977cea19397612d9fa"],"/styles/local-library.css":[21728,"0a7adab0567f2672042f13b6f0fe9e3e62324af5525612e1f63e2a07c7715650"],"/styles/local-reader.css":[1200,"e19b1500c72d45ffd841156186bdcca9e8fdf3355de885927f4fcbb6294c6d2e"],"/styles/login.css":[6362,"f0a9de6cf918730071c3a4156deff81303d60ac0aae44702a3209e985d248d28"],"/styles/metadata-page.css":[64990,"59f99d199192decf55f4d55cc10171c821d6b4cc49b85d1fad792620db1ecc03"],"/styles/non-auth-autofill-guard.css":[304,"08f818dae5e5ebd32c932e4cf8338192d4a8cf26be8ca3826a88b44e7fd4e731"],"/styles/owner.css":[42333,"132649581ddf3143178905dd7b5df9daf4d5859e1fcab437f83e5bd0868f864e"],"/styles/reader-ux-v747.css":[7021,"c1fbf11e858768fa91bffd5cde685fd5968578aa99901c49258ed7c067d74b92"],"/styles/scroll-to-top.css":[1380,"21d46418b1224496b03b41840987f1beec3fa0e49c7008a01b717b926771afbb"],"/styles/server-connection-status.css":[1190,"59c62cd0b4ca5e932ad7b8ce60027381d29ad0d40c3a1fa4249decc8584ca1a4"],"/styles/skeleton-v675.css":[4811,"14cdd19e13fa50b97021d5adfb70a7aad8c2a04fddad3998cb9f77fc457150aa"],"/styles/theme-contract.css":[6725,"888745887be27783f64122fa952da5a24c7eb81a43c20cb0c17d4201cfa2b16c"],"/styles/update-banner.css":[4970,"1d06d20b660648c67484e9d74b6530d0ab1ac7f496f889dd6902530dd805682d"],"/styles/ux-v749.css":[1756,"b28f22eefaea4ab01db6d1cb16422b6c87f1d35988d86382a8c4f95a3e379358"],"/styles/ux-v751.css":[1632,"4f91f1c3bc9015dc3863289eca2462516b46495b2b1725ecc9e8494989d9523f"]});
// PWA_CONTENT_HASHES_END
const LOCAL_APP_READY = '/__txt_reader_local_app_ready__';
const LOCAL_APP_INVENTORY = '/__txt_reader_local_app_inventory__';
const LOCAL_LIBRARY_READY = '/__txt_reader_local_library_ready__';
// These are sufficient to open a local TXT picker with no network. The much
// larger reader package is prepared separately and may fail independently.
const LEGACY_LOCAL_LIBRARY_CORE = Object.freeze([
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/metadata-gamepad.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/settings/gamepad-model.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/settings/gamepad-chords.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/settings/shortcut-model.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/core/storage.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/core/utils.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/hardware-navigation.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/ui/focus-navigation.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/library-gamepad-navigation.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/gamepad-modal-input.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/keyboard-modal-input.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/settings/shortcut-match.mjs`,
  '/local-library.html',
  '/service-worker-register.js',
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/local-appearance-boot.js`,
  `/local-assets/${STATIC_ASSET_REVISION}/styles/local-appearance.css`,
  `/local-assets/${STATIC_ASSET_REVISION}/styles/local-library.css`,
  `/local-assets/${STATIC_ASSET_REVISION}/styles/local-library-views.css`,
  `/local-assets/${STATIC_ASSET_REVISION}/styles/local-library-embedded.css`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/standalone-language.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/standalone-language-ja.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/standalone-language-zh.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/settings/site-language-runtime.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/settings/site-language-messages.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/settings/site-language-en.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/settings/site-language-en-full.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/settings/site-language-en-slots.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/local/txt-export.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/local/library-page.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/local/font-controls.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/local/font-store.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/local/font-preferences.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/local/book-presentation.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/local/library-layout.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/local/library-store.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/local/segment-index.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/features/reader/text-blocks.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/local/sha256-stream.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/local/storage-capacity.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/local/library-ui-settings.mjs`
]);
const LOCAL_READER_CORE = Object.freeze([
  '/local-reader.html',
  '/service-worker-register.js',
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/local/reader-entry.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/local/reader-api.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/main.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/rebuild/core/app-shell.mjs`,
  `/local-assets/${STATIC_ASSET_REVISION}/scripts/reader-entry-guard.js`,
  `/local-assets/${STATIC_ASSET_REVISION}/styles/app.css`,
  `/local-assets/${STATIC_ASSET_REVISION}/styles/local-reader.css`
]);
let localAppPreparation;
let localPreparationExplicit=false;
let localPreparationProgress;
const localPreparationPorts = new Set();
// LOCAL_COMMON_LIBRARY_CORE_START
const LOCAL_LIBRARY_CORE = Object.freeze([
  "/local-assets/e1bbfc36556f/fragments/app-shell.html",
  "/local-assets/e1bbfc36556f/fragments/deferred/bookmarks.html",
  "/local-assets/e1bbfc36556f/fragments/deferred/devtools.html",
  "/local-assets/e1bbfc36556f/fragments/deferred/read-data.html",
  "/local-assets/e1bbfc36556f/fragments/deferred/search.html",
  "/local-assets/e1bbfc36556f/fragments/deferred/settings.html",
  "/local-assets/e1bbfc36556f/fragments/library-shell.html",
  "/local-assets/e1bbfc36556f/scripts/keyboard-navigation.js",
  "/local-assets/e1bbfc36556f/scripts/local-appearance-boot.js",
  "/local-assets/e1bbfc36556f/scripts/non-auth-autofill-guard.js",
  "/local-assets/e1bbfc36556f/scripts/pwa-status-bar.js",
  "/local-assets/e1bbfc36556f/scripts/reader-entry-guard.js",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/adult-content.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/api.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/app-shell.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/appearance-history.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/boot-recovery.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/bulk-job-request.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/cover-assets.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/epub-export.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/feature-fragments.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/foreground-idle.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/foreground-poll.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/localized-file-input.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/offline-shell.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/offline-store.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/pending-storage.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/performance-metrics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/progress-hydration.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/progress-novel-hydration.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/progress-persistence.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/progress-storage.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/runtime-errors.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/scroll-to-top-loader.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/storage.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/ui-locale.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/user-scope-bootstrap.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/core/utils.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/bookmark-view.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/model.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-cleanup.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-import-array-merge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-import-constants.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-import-detail-builders.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-import-diff-export.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-import-merge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-import-progress-merge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-import-user-tags.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-import.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-modal.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-model.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-preview-bulk-toolbar.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-preview-detail-modal.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-preview-entries.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-preview-filter.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-preview-results.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-preview.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/bookmarks/read-data-rollback.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/control-layout-defaults.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/control-layout-model.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/control-layout-patch.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/control-layout-sync.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/control-layout.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/control-toolbar-menu.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/devtools/controls.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/devtools/report-formatters.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/devtools/report.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/gamepad-modal-input.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/hardware-access.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/hardware-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/hardware-input.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/hardware-navigation.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/hardware-reader-loading.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/keyboard-modal-input.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/lazy-features.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-access-reconcile.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-access-state-filter.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-action-audit-diagnostics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-action-audit-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-action-audit-summary.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-action-orchestrator-bridge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-action-orchestrator.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-action-prompts.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-activity.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-adult-display.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-app-api.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-async-event-errors.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-bulk-selection.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-card-size.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-catalog-loader.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-core-operations-bridge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-current-selection.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-drag-drop-contract.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-drag-drop.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-empty-renderer.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-event-delegation-bridge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-event-delegation.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-explorer-renderer.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-extent-badge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-facet-context.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-favorites-bridge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-favorites-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-focused-path.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-folder-filter-picker.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-full-renderer.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-gamepad-navigation.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-header-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-header-scroll-state.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-install-controls-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-install-orchestrator.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-list-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-load-state.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-local-folder.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-local-tab.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-logout-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-metadata-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-model.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-move-picker.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-mutation-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-mutation-formatters.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-navigation-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-navigation-bridge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-navigation-context.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-page-startup.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-paths.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-personal-trash.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-prototype-diagnostics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-prototype-rows.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-quick-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-quick-list.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-recent-sync.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-render-options.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-render-orchestrator.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-return-state.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-row-diagnostics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-runtime-config.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-runtime-dependency-bags.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-runtime-deps-bridge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-scroll-anchor.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-search-history.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-shelf-controls.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-shelf-display-patch.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-shelf-facets-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-shelf-filters.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-shelf-live-paging.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-shelf-paging-contract.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-shelf-render-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-shelf-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-shelf-scroll-view.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-shuffle.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-smart-shelves.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-tag-browser.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-tag-facet-pages.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-tag-filter-controls.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-title-jump.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-trash-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-tree-render-fixture.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-tree-renderer.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-tree-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-user-tags.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-variant-file-delete.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-variant-group-dialog.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-variant-local-merge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-variant-representative-dialog.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-auto-fallback-reset.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-diagnostics-capture.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-diagnostics-event.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-diagnostics-formatters.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-diagnostics-summary.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-fallback-policy.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-gate-audit.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-gate-detail.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-gate-diagnostics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-history-record.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-operations-bridge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-prototype-window-diagnostics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-recording-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-render-cache.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-render-reporting.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-render-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-render-scheduler.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-row-inspection.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-rows-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-runtime-state.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-session-diagnostics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-session-fallback.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-session-payload.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-session-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-trial-diagnostics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-trial-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library-virtual-window-renderer.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/library.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-comparison.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-gamepad.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-job-card-patch.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-job-cards.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-job-render-cache.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-page-bulk-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-page-detail-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-page-detail-controller.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-page-file-delete.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-page-job-summary-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-page-jobs-controller.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-page-list-window.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-page-move.77f9ee235d8e.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-page-move.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-page-relink.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-page-selection.7808f98f9fd6.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-page-selection.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-page-toast.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-page-view-helpers.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-responsive.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-wait-policy.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-work-data-window.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-work-list-selection.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-work-paging-coordinator.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/metadata-work-summary-cache.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/owner-style-loader.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader-library-bridge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader-route-intent.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/anchor-regression-report.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/annotation-model.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/annotation-selection.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/appearance-gestures.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/cache-delete-formatters.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/cache-diagnostics-unavailable.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/cache-diagnostics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/cache-novel-stats.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/cache-prune-diagnostics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/cache-prune-plan.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/cache-record-formatters.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/cache-store.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chapter-anchors.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chapter-drawer.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chapter-edge-gesture.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chapter-end-anchor.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chapter-measurement-window.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chapter-navigation.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chapter-pagination-budget.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chapter-settle-anchor.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chapter-spread-index.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chapter-text-presentation.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chapter-view.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chrome-anchor.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chunk-headings.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chunk-window-diagnostics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chunk-window-prune.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chunk-window-scroll-budget.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/chunk-window.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/constants.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/control-prefs.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/coordinates.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/dom-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/failure-reporting.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/illustration-quality.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/illustration-viewer.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/internal-chapter-controls.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/internal-chapters.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/jump-panel.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/keyboard-navigation.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/load-chunk-side-effects.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/manual-diagnostics-snapshot.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/manual-diagnostics-storage.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/navigation-intent.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/navigation-page-animation.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/offline-status-formatters.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/offline-status.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/open-state.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/page-intent.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/page-layout-settler.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/paged-consumption-ledger.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/paged-content-cursor.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/paged-illustration-visibility.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/paged-mixed-projection-window.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/paged-mode-bridge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/paged-mode.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/paged-mutation-filter.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/paged-page-animation.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/paged-page-geometry.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/paged-page-surface.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/paged-projection-window.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/paged-spread-cursor-transaction.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/paged-virtual-cursor-index.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/prefetch-queue.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/prefetch-schedule.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/prefetch-snapshot.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/progress.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/reading-mode-anchor.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/request-guards.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/scroll-side-effects.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/text-blocks.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-anchor-trace.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-append-mutation-utils.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-append-policy-utils.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-diagnostic-recorder.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-layout-anchor-utils.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-layout-diagnostics-export.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-layout-diagnostics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-layout-report-labels.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-layout-state-manager.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-layout.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-native-scroll-policy.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-render-maintenance.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-render-stability.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-render-window.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-row-index-utils.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-row-measurement.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-row-renderer.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-row-signature.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-scroll-stability.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-target-resolution.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-viewport-controller.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-viewport-progress-diagnostics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/reader/virtual-window-range-stability.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/action-button-layout.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/action-ui.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/button-wiring.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/cache-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/cache-diagnostics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/cache-management-panel-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/cache-management-panel.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/diagnostics-panel.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/dom-smoke-markers.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/dom-smoke-panel-renderer.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/dom-smoke-panel.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/export-utils.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/import-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/import-scope-panel.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/import-writeback.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/local-maintenance-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/modal-layer.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/navigation.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/orchestration.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/policy-checklist-panel.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/recovery-format.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/search-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/search-coverage-modal-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/search-coverage-modal-renderers.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/search-diagnostics-copy-payload.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/search-diagnostics.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/search-panel-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/search-panel-renderers.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/search-panel.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/snapshot-export.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/summary-panel.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/recovery/sync-devtools-bridges.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/announcement-formatters.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/coverage-summary.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/filter-controls.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/filter-summary.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/foreground-gate.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/jump-info.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/jump-status.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/live-dom-diagnostics-snapshot.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/matcher.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/navigation-ui.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/remocon-ui.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/result-labels.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/results-view.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/retry-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/retry-dispatcher.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/run-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/search-performance-profile.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/session-reset.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/session-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/status-detail-rows.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/status-formatters.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/search/status-panel.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/appearance-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/appearance.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/binding-controls.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/clock-format.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/control-dom-utils.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/controls.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/custom-css-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/custom-css-utils.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/custom-css.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/data-tools.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/editor-confirmations.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/font-choice-card.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/font-face-registry.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/font-list-request.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/font-resources.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/font-upload-results.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/fonts.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/functional-labels.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/functional-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/gamepad-chords.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/gamepad-model.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/gamepad-settings.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/keyboard-presets.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/library-virtual-status.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/local-capabilities.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/manual-diagnostics-controls.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/opds-token.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/preprocess-summary.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/preprocess.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/reader-settings-scope.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/recording-state.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/safe-area-constants.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/safe-area-context-labels.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/safe-area-context.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/safe-area-controls.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/safe-area-debug-formatters.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/safe-area-debug.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/safe-area-labels.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/safe-area-profile-actions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/safe-area-profile-labels.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/safe-area-profile-prompt.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/safe-area-profiles.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/safe-area-slot-layout.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/safe-area-template-factory.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/safe-area-template-labels.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/sharing-status.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/shortcut-match.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/shortcut-model.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/shortcuts.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/site-language-en-full.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/site-language-en-slots.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/site-language-en.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/site-language-messages.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/site-language-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/site-language.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/tab-switching.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/theme-color-utils.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/theme-editor.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/theme-file-utils.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/theme-presets.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/ui-font-modal.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/ui-fonts.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync-devtools.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/book-changes-pending.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/device-management.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/device-preference-pending.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/device-state-write.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/offline-conflict-controls.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/periodic-device-sync.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/periodic-state-push.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/preference-change-sync.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/preference-sync-pending.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/progress-freshness-merge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/recent-open-pending.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/server-state-hydration.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/settings-sharing-migration.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/settings-sharing-policy.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/settings-sync-toggle.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/shared-content-sync-pending.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/shared-state-write.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/sync-context.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/sync-formatters.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/sync-result.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/sync/sync-write-retry-policy.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/theme-settings.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/txt-batch-download.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/txt-batch-stream.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/txt-download.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/ui.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/ui/dialog-prompts.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/ui/elements.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/ui/file-result-list.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/ui/focus-navigation.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/ui/library-adult-tag-controls.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/ui/library-refresh-controls.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/ui/mobile-sheet-state.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/ui/modal-focus-manager.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/ui/notifications.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/ui/viewport-fit.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/library-page.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/book-data.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/book-presentation.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/catalog.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/cbz-import.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/chapter-parser.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/control-layout-bridge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/device-preferences-bridge.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/document-import.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/epub-export.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/epub-import.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/epub-zip.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/font-controls.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/font-preferences.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/font-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/font-store.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/foreground-refresh.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/illustrated-import.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/illustrated-preset-sync.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/import-batch.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/import-dialog.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/input-preferences-runtime.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/language-catalog.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/library-api.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/library-backup.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/library-layout.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/library-page.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/library-shell-entry.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/library-shell.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/library-store.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/library-tools.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/library-ui-settings.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/offline-conflict-decisions.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/read-data-cleanup.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/reader-api.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/reader-entry.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/segment-index.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/sha256-stream.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/shared-gamepad-reconcile.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/storage-capacity.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/title-index.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/txt-export.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/local/txt-zip.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/main.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/metadata-page.067a769fd191.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/metadata-page.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/mobile.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/shared/comic-source-types.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/shared/document-source-types.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/shared/illustrated-preset-rules.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/shared/library-identifiers.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/shared/prune-novel-progress.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/shared/read-data-cleanup.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/shared/shelf-card-wire.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/site.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/state/app-state.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/state/preferences.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/vendor/book-markup.mjs",
  "/local-assets/e1bbfc36556f/scripts/rebuild/version.mjs",
  "/local-assets/e1bbfc36556f/scripts/scroll-to-top.js",
  "/local-assets/e1bbfc36556f/scripts/standalone-language-ja.mjs",
  "/local-assets/e1bbfc36556f/scripts/standalone-language-zh.mjs",
  "/local-assets/e1bbfc36556f/scripts/standalone-language.mjs",
  "/local-assets/e1bbfc36556f/scripts/theme-boot.js",
  "/local-assets/e1bbfc36556f/styles/admin-users.css",
  "/local-assets/e1bbfc36556f/styles/app-late-overrides.css",
  "/local-assets/e1bbfc36556f/styles/app-overlay-core.css",
  "/local-assets/e1bbfc36556f/styles/app-reader-core.css",
  "/local-assets/e1bbfc36556f/styles/app-reader-fullscreen.css",
  "/local-assets/e1bbfc36556f/styles/app.css",
  "/local-assets/e1bbfc36556f/styles/control-layout.css",
  "/local-assets/e1bbfc36556f/styles/deferred/bookmarks.css",
  "/local-assets/e1bbfc36556f/styles/deferred/common.css",
  "/local-assets/e1bbfc36556f/styles/deferred/devtools.css",
  "/local-assets/e1bbfc36556f/styles/deferred/hardware-controls.css",
  "/local-assets/e1bbfc36556f/styles/deferred/read-data.css",
  "/local-assets/e1bbfc36556f/styles/deferred/reader-chapters.css",
  "/local-assets/e1bbfc36556f/styles/deferred/reader-illustration-viewer.css",
  "/local-assets/e1bbfc36556f/styles/deferred/reader-pages.css",
  "/local-assets/e1bbfc36556f/styles/deferred/search.css",
  "/local-assets/e1bbfc36556f/styles/deferred/settings.css",
  "/local-assets/e1bbfc36556f/styles/deferred/txt-download.css",
  "/local-assets/e1bbfc36556f/styles/dialog-layout.css",
  "/local-assets/e1bbfc36556f/styles/entry-router.css",
  "/local-assets/e1bbfc36556f/styles/gamepad-navigation.css",
  "/local-assets/e1bbfc36556f/styles/library-core.css",
  "/local-assets/e1bbfc36556f/styles/library-page.css",
  "/local-assets/e1bbfc36556f/styles/library-shell-base.css",
  "/local-assets/e1bbfc36556f/styles/library-tree-paging.css",
  "/local-assets/e1bbfc36556f/styles/library-ux-v746.css",
  "/local-assets/e1bbfc36556f/styles/library-ux-v747.css",
  "/local-assets/e1bbfc36556f/styles/library-ux-v749.css",
  "/local-assets/e1bbfc36556f/styles/library-ux-v751.css",
  "/local-assets/e1bbfc36556f/styles/local-appearance.css",
  "/local-assets/e1bbfc36556f/styles/local-library-embedded.css",
  "/local-assets/e1bbfc36556f/styles/local-library-shell.css",
  "/local-assets/e1bbfc36556f/styles/local-library-views.css",
  "/local-assets/e1bbfc36556f/styles/local-library.css",
  "/local-assets/e1bbfc36556f/styles/local-reader.css",
  "/local-assets/e1bbfc36556f/styles/login.css",
  "/local-assets/e1bbfc36556f/styles/metadata-page.css",
  "/local-assets/e1bbfc36556f/styles/non-auth-autofill-guard.css",
  "/local-assets/e1bbfc36556f/styles/owner.css",
  "/local-assets/e1bbfc36556f/styles/reader-ux-v747.css",
  "/local-assets/e1bbfc36556f/styles/scroll-to-top.css",
  "/local-assets/e1bbfc36556f/styles/server-connection-status.css",
  "/local-assets/e1bbfc36556f/styles/skeleton-v675.css",
  "/local-assets/e1bbfc36556f/styles/theme-contract.css",
  "/local-assets/e1bbfc36556f/styles/update-banner.css",
  "/local-assets/e1bbfc36556f/styles/ux-v749.css",
  "/local-assets/e1bbfc36556f/styles/ux-v751.css",
  "/local-library.html",
  "/service-worker-register.js",
  "/local-assets/e1bbfc36556f/scripts/rebuild/features/settings/brand-labels.mjs"
]);
// LOCAL_COMMON_LIBRARY_CORE_END
// LOCAL_OFFLINE_PACKS_START
const LOCAL_PACK_EXTRA_FILES = Object.freeze(["/local-assets/e1bbfc36556f/scripts/rebuild/features/search/search-worker.js"]);
const LOCAL_OFFLINE_PACKS = Object.freeze([{"name":"01.json","start":0,"count":116,"bytes":1046849,"sha256":"00b20a4f6155050d519ed42f6564e4398dc7ff11fcbd362c03104306522f6006"},{"name":"02.json","start":116,"count":105,"bytes":965470,"sha256":"345677638db2616146edb4d9b37f1bcd1e55abc3eaae0dbf7609dd37d2659e67"},{"name":"03.json","start":221,"count":81,"bytes":934165,"sha256":"8858d8f26206073b694ee78504ec9426abd6e6cf5c153ccf4a2a061d6ef8d87d"},{"name":"04.json","start":302,"count":119,"bytes":932708,"sha256":"59aad54599294cfe1f5968ea9a9418a7a739f899983cffeaf8f5a5f8d3a67a3c"},{"name":"05.json","start":421,"count":48,"bytes":1039499,"sha256":"672f98509da8e9dbc6bd4f0326f3881dce3dd36b56094f39a97eba56b9ebab4c"},{"name":"06.json","start":469,"count":66,"bytes":1024509,"sha256":"883427390ec321cd68684b8ff67b327b9da09dd6c6ccc2dc77aacc5816001413"},{"name":"07.json","start":535,"count":47,"bytes":1018238,"sha256":"84c400a3b939583c641684d29d1601fc48c968a69f3e2511f2662a54925f42cf"},{"name":"08.json","start":582,"count":2,"bytes":35102,"sha256":"10c756a8cd738f24aa6d5d64fbff0cb86ed8a346cb9c28f8ab928e63426c8bc9"}]);
// LOCAL_OFFLINE_PACKS_END
const SHARED_LOCAL_ASSETS = new Set(LOCAL_LIBRARY_CORE.filter(path=>path.startsWith('/local-assets/')));
const LOCAL_PACK_FILES = [...SHARED_LOCAL_ASSETS,...LOCAL_PACK_EXTRA_FILES];
const LOCAL_PACK_REPAIR_LIMIT = 8;
// LOCAL_OFFLINE_LABELS_START
const LOCAL_OFFLINE_LABELS = {"ko":{"local":"로컬 서재","unready":"오프라인 앱 준비를 완료하지 못했습니다. 온라인에서 다시 시도해 주세요."},"en":{"local":"Local library","unready":"Offline app preparation is incomplete. Try again while online."},"ar":{"local":"المكتبة المحلية","unready":"إعداد التطبيق دون اتصال غير مكتمل. حاول مرة أخرى أثناء الاتصال بالإنترنت."},"cs":{"local":"Místní knihovna","unready":"Příprava offline aplikace není dokončena. Zkuste to znovu, když jste online."},"de":{"local":"Lokale Bibliothek","unready":"Die Offline-App-Vorbereitung ist unvollständig. Versuchen Sie es erneut, während Sie online sind."},"el":{"local":"Τοπική βιβλιοθήκη","unready":"Η προετοιμασία της εφαρμογής εκτός σύνδεσης δεν έχει ολοκληρωθεί. Δοκιμάστε ξανά ενώ είστε συνδεδεμένοι."},"es":{"local":"Biblioteca local","unready":"La preparación de la aplicación sin conexión está incompleta. Inténtalo de nuevo mientras estás en línea."},"fr":{"local":"Bibliothèque locale","unready":"La préparation de l'application hors ligne est incomplète. Réessayez en ligne."},"hi":{"local":"स्थानीय लाइब्रेरी","unready":"ऑफ़लाइन ऐप की तैयारी अधूरी है। ऑनलाइन रहते हुए पुनः प्रयास करें."},"id":{"local":"Perpustakaan lokal","unready":"Persiapan aplikasi offline belum selesai. Coba lagi saat online."},"it":{"local":"Biblioteca locale","unready":"La preparazione dell'app offline è incompleta. Riprova mentre sei online."},"ja":{"local":"ローカル本棚","unready":"オフラインアプリの準備が不完全です。オンライン中にもう一度試してください。"},"ms":{"local":"Perpustakaan setempat","unready":"Penyediaan apl luar talian tidak lengkap. Cuba lagi semasa dalam talian."},"nl":{"local":"Lokale bibliotheek","unready":"De offline app-voorbereiding is onvolledig. Probeer het opnieuw terwijl u online bent."},"pl":{"local":"Biblioteka lokalna","unready":"Przygotowanie aplikacji offline jest niekompletne. Spróbuj ponownie, będąc online."},"pt-br":{"local":"Biblioteca local","unready":"A preparação do aplicativo off-line está incompleta. Tente novamente enquanto estiver online."},"ro":{"local":"Bibliotecă locală","unready":"Pregătirea aplicației offline este incompletă. Încercați din nou în timp ce sunteți online."},"ru":{"local":"Локальная библиотека","unready":"Подготовка автономного приложения не завершена. Попробуйте еще раз, находясь в сети."},"sv":{"local":"Lokalt bibliotek","unready":"Offlineappförberedelser är ofullständiga. Försök igen medan du är online."},"th":{"local":"คลังหนังสือในเครื่อง","unready":"การเตรียมแอปออฟไลน์ไม่สมบูรณ์ ลองอีกครั้งขณะออนไลน์"},"tr":{"local":"Yerel kitaplık","unready":"Çevrimdışı uygulama hazırlığı tamamlanmadı. Çevrimiçiyken tekrar deneyin."},"uk":{"local":"Локальна бібліотека","unready":"Підготовка автономної програми не завершена. Повторіть спробу під час онлайн."},"vi":{"local":"Thư viện cục bộ","unready":"Việc chuẩn bị ứng dụng ngoại tuyến chưa hoàn tất. Hãy thử lại khi trực tuyến."},"zh-cn":{"local":"本地书库","unready":"离线应用程序准备不完整。在线时重试。"},"zh-tw":{"local":"本機書庫","unready":"離線應用程式準備不完整。線上時重試。"}};
// LOCAL_OFFLINE_LABELS_END
const localCacheKey = url => normalizedStaticCacheRequest(new Request(new URL(url,self.location.origin).href,{credentials:'same-origin'}));
const optionalLocalLanguage = path => /\/scripts\/(?:offline-language|language-bootstrap)\/[a-z0-9-]+\.mjs$/.test(path);
// Share only overlapping checks, never a lasting readiness result. The next
// request still detects a cache entry evicted after the previous check.
const localReadinessChecks=new Map();
let currentLocalReadiness=null;
function shareLocalReadiness(key,run){
 if(localReadinessChecks.has(key))return localReadinessChecks.get(key);
 const pending=Promise.resolve().then(run).finally(()=>{if(localReadinessChecks.get(key)===pending)localReadinessChecks.delete(key);});
 localReadinessChecks.set(key,pending);return pending;
}
function withCurrentLocalReadiness(run){
 const shared=currentLocalReadiness??={view:localReadinessView(),users:0,invalidated:false};
 shared.users++;
 return Promise.resolve().then(()=>run(shared.view))
  .then(result=>shared.invalidated?withCurrentLocalReadiness(run):result)
  .finally(()=>{if(--shared.users===0&&currentLocalReadiness===shared)currentLocalReadiness=null;});
}
function invalidateCurrentLocalReadiness(){
 if(currentLocalReadiness)currentLocalReadiness.invalidated=true;
 currentLocalReadiness=null;
 for(const key of ['status','reader',LOCAL_APP_CACHE])localReadinessChecks.delete(key);
}
function isLocalDocumentPath(path){
 return path==='/local-library.html'||path==='/local-reader.html';
}
function localAssetRevision(path){
 return /^\/local-assets\/([a-f0-9]{12})\//.exec(path)?.[1];
}
function localInventoryMatches(inventory,build,revision){
 if(inventory?.build!==build||inventory.revision!==revision||!Array.isArray(inventory.files)
  ||inventory.files.length<LOCAL_READER_CORE.length||inventory.files.length>800)return false;
 return inventory.files.every(path=>{
  if(typeof path!=='string')return false;
  if(isLocalDocumentPath(path)||path==='/service-worker-register.js')return true;
  return localAssetRevision(path)===revision&&new URL(path,self.location.origin).pathname===path;
 });
}
function validLocalDocument(response,build,revision){
 if(!response?.ok||response.redirected||response.headers.get('X-TXT-Reader-Build')!==build)return false;
 const assetBuild=response.headers.get('X-TXT-Reader-Asset-Build');
 const assetRevision=response.headers.get('X-TXT-Reader-Asset-Revision');
 return (!assetBuild||assetBuild===build)&&(!assetRevision||assetRevision===revision)&&/^text\/html(?:;|$)/i.test(response.headers.get('Content-Type')||'');
}
function localReadinessView(cacheName=LOCAL_APP_CACHE,build=BUILD,revision=STATIC_ASSET_REVISION){
 let cache,keys,libraryMarker,appMarker,inventory;
 const entries=new Map();
 const open=()=>cache??=caches.open(cacheName);
 return {
  open,
  keys:()=>keys??=open().then(cache=>cache.keys()).then(requests=>new Set(requests.map(request=>request.url))),
  libraryMarker:()=>libraryMarker??=open().then(cache=>cache.match(localCacheKey(LOCAL_LIBRARY_READY))),
  appMarker:()=>appMarker??=open().then(cache=>cache.match(localCacheKey(LOCAL_APP_READY))),
  inventory:()=>inventory??=open().then(cache=>cachedLocalInventory(cache,build,revision)),
  inspect(path){
   if(!entries.has(path))entries.set(path,open().then(async cache=>{
    const response=await cache.match(localCacheKey(path));
     const url=new URL(path,self.location.origin);
     if(isLocalDocumentPath(path)){
      if(!validLocalDocument(response,build,revision))return false;
     }else if(url.pathname==='/service-worker-register.js'){
      if(!validLocalCoordinator(url,response,revision))return false;
     }else if(!validReaderShellAsset(url,response,revision,build))return false;
     return (await response.text()).trim().length>0;
   }));
   return entries.get(path);
  }
 };
}
function localAppStatus(){
 return shareLocalReadiness('status',()=>withCurrentLocalReadiness(async view=>{
  const [readerReady,libraryReady]=await Promise.all([checkLocalAppReady(view),checkLibraryBundleReady(LOCAL_APP_CACHE,view)]);
  return {ready:readerReady&&libraryReady,libraryReady};
 }));
}
function localAppReady(){return shareLocalReadiness('reader',()=>withCurrentLocalReadiness(checkLocalAppReady));}
async function cachedLocalInventory(cache,build,revision){
 try{
  const record=await cache.match(new URL(LOCAL_APP_INVENTORY,self.location.origin).href);
  const inventory=await record?.json();
   if(!localInventoryMatches(inventory,build,revision))return null;
  return inventory;
 }catch{return null;}
}
async function checkLocalAppReady(view=localReadinessView()){
 try{
  if(!(await view.appMarker())?.ok)return false;
  // A marker alone cannot establish readiness. CacheStorage eviction can
  // remove one lazy executable while leaving the critical entry points intact.
  const inventory=await view.inventory();
  if(!inventory)return false;
  // Explicitly reject a missing or empty executable entry point; never
  // claim complete readiness for a damaged reader bundle.
  const paths=[...LOCAL_READER_CORE,...inventory.files.filter(path=>!optionalLocalLanguage(path))];
  return await checkLocalPaths(view,paths,LOCAL_READER_CORE);
 }catch{return false;}
}
async function checkLocalPaths(view,paths,inspect=[]){
 const keys=await view.keys();
 if(paths.some(path=>!keys.has(localCacheKey(path).url)))return false;
 return (await Promise.all(inspect.map(path=>view.inspect(path)))).every(Boolean);
}
const localBundleCaches=new Map();
function localBundleParts(name){
 const match=/^txt-reader-local-app-(rebuild-v\d+)-([a-f0-9]{12})$/.exec(name);
 return match?{build:match[1],revision:match[2]}:null;
}
function previousLocalBundles(names){
 // Cache names arrive in creation order. Prefer the newer revision when
 // multiple caches share the same build number.
 return names.filter(name=>name!==LOCAL_APP_CACHE&&localBundleParts(name)).reverse()
  .sort((a,b)=>Number(localBundleParts(b).build.slice(9))-Number(localBundleParts(a).build.slice(9)));
}
function libraryBundleReady(cacheName=LOCAL_APP_CACHE){
 return shareLocalReadiness(cacheName,()=>cacheName===LOCAL_APP_CACHE
  ?withCurrentLocalReadiness(view=>checkLibraryBundleReady(cacheName,view)):checkLibraryBundleReady(cacheName));
}
function localLibraryEntryPath(path){
 return path==='/local-library.html'||path==='/service-worker-register.js'||/\/(?:library-shell-entry|app-shell|main)\.mjs$/.test(path);
}
async function checkLibraryBundleReady(cacheName=LOCAL_APP_CACHE,view){
 try{
  const parts=localBundleParts(cacheName);if(!parts)return false;
  view??=localReadinessView(cacheName,parts.build,parts.revision);
  // Verify actual essential files, even when a previous optional download
  // failed before writing a readiness marker. No account data is in this cache.
  const core=Number(parts.build.slice(9))<1142?LEGACY_LOCAL_LIBRARY_CORE:LOCAL_LIBRARY_CORE;
  let paths=core.map(path=>path.replaceAll(STATIC_ASSET_REVISION,parts.revision));
  const keys=await view.keys();
  const hasMarker=(await view.libraryMarker())?.ok;
  let verified=cacheName===LOCAL_APP_CACHE&&hasMarker;
  if(cacheName===LOCAL_APP_CACHE&&!hasMarker&&(await view.appMarker())?.ok){
   const inventory=await view.inventory();
   if(inventory){
    const files=new Set(inventory.files);
    verified=paths.every(path=>files.has(path));
   }
  }
  if(cacheName!==LOCAL_APP_CACHE && hasMarker){
   // A complete bundle records its own content-addressed names. Using the
   // current worker's filenames would reject valid cache entries after a patch.
   const inventory=await view.inventory();
   const savedPaths=inventory?.files.filter(path=>!optionalLocalLanguage(path));
   if(savedPaths?.every(path=>keys.has(localCacheKey(path).url))){
    const entries=paths.filter(localLibraryEntryPath);
    paths=[...savedPaths,...entries];
    verified=true;
   }
  }
  // A current marker comes from the validated cache fill. Detect eviction by
  // key, and read the entry bodies so an empty shell cannot appear ready.
  const inspect=verified?paths.filter(localLibraryEntryPath):paths;
  if(!await checkLocalPaths(view,paths,inspect))return false;
  localBundleCaches.set(parts.revision,cacheName);return true;
 }catch{return false;}
}
async function localLibraryReady(){return libraryBundleReady();}
async function availableLibraryBundle(){
 if(await libraryBundleReady())return LOCAL_APP_CACHE;
 const old=previousLocalBundles(await caches.keys());
 for(const name of old)if(await libraryBundleReady(name))return name;
 return null;
}
async function previousLocalAsset(request,clientId,state){
 const url=new URL(request.url),revision=localAssetRevision(url.pathname);
 if(url.origin!==self.location.origin||!clientId||!revision||revision===STATIC_ASSET_REVISION)return null;
 if(state===undefined)state=await getClientBuildState(clientId);
 if(!state?.local){
  const client=await self.clients.get(clientId).catch(()=>null);
  if(!client||!isLocalDocumentPath(new URL(client.url).pathname))return null;
 }
 if(state?.local&&state.revision&&state.revision!==revision)return null;
 const requested=requestedBuild(url);
 if(requested&&state?.local&&state.build&&state.build!==requested)return null;
 const build=state?.local&&/^rebuild-v\d+$/.test(state.build)?state.build:requested;
 let name=build?`txt-reader-local-app-${build}-${revision}`:localBundleCaches.get(revision);
 if(!name){
  name=previousLocalBundles(await caches.keys()).find(name=>localBundleParts(name).revision===revision);
  if(name)localBundleCaches.set(revision,name);
 }
 if(!name)return null;
 const saved=await caches.match(normalizedStaticCacheRequest(request),{cacheName:name}).catch(()=>null);
 return validReaderShellAsset(url,saved,revision,localBundleParts(name).build)?saved:null;
}
function localCoordinatorUrl(build,revision){
 const url=new URL('/service-worker-register.js',self.location.origin);
 url.search=new URLSearchParams({v:build,localRevision:revision});
 return url;
}
function validLocalCoordinator(url,response,revision){
 const received=response?.headers.get('X-TXT-Reader-Asset-Revision');
 return response?.ok&&!response.redirected&&validStaticAssetType(url,response)&&(!revision||!received||received===revision);
}
async function fetchLocalCoordinator(build,revision,signal){
 const url=localCoordinatorUrl(build,revision);
 const response=await fetch(url,{credentials:'same-origin',cache:'no-store',signal});
 return validLocalCoordinator(url,response,revision)&&response.headers.get('X-TXT-Reader-Asset-Revision')===revision
  ? response : Response.error();
}
// Cross-release reuse is a byte-identity optimization, not a build-policy
// exception. Only current revision URLs are eligible; documents and markers
// are always release-specific. Previous caches remain intact for old clients.
let historicalContentSources;
const CONTENT_DELTA_REPAIR_LIMIT=16;
function currentContentIdentity(url){
 if(url.origin!==self.location.origin||url.hash||[...url.searchParams.keys()].some(key=>key!=='v')
  ||(url.searchParams.has('v')&&url.searchParams.get('v')!==BUILD))return null;
 const match=/^\/(?:asset-revisions|local-assets)\/([a-f0-9]{12})(\/(?:scripts|styles|fragments)\/.+)$/.exec(url.pathname);
 if(!match||match[1]!==STATIC_ASSET_REVISION)return null;
 const identity=PWA_CONTENT_HASHES[match[2]];
 return identity?{relative:match[2],bytes:identity[0],hash:identity[1]}:null;
}
async function collectHistoricalContentSources(){
 const names=await caches.keys();
 const groups=['local-app','static','offline-shell'];
 const selected=groups.flatMap(group=>names.map(name=>{
  const match=/^txt-reader-(local-app|static|offline-shell)-(rebuild-v(\d+))-([a-f0-9]{12})$/.exec(name);
  if(!match||match[1]!==group||name===LOCAL_APP_CACHE||name===STATIC_CACHE||name===READER_SHELL_CACHE||Number(match[3])>Number(BUILD.slice(9)))return null;
  return {name,build:match[2],number:Number(match[3]),revision:match[4]};
 }).filter(Boolean).reverse().sort((a,b)=>b.number-a.number).slice(0,2));
 const sources=new Map();
 for(const source of selected){
  // CacheStorage.match never creates an absent cache. Opening here is safe
  // for retained caches; if activation already deleted one, skip its empty keys.
  if(!(await caches.keys()).includes(source.name))continue;
  const cache=await caches.open(source.name);
  const keys=await cache.keys();
  if(keys.length>1200)continue;
  for(const key of keys){
   const url=new URL(key.url);
   const match=/^\/(?:asset-revisions|local-assets)\/([a-f0-9]{12})(\/(?:scripts|styles|fragments)\/.+)$/.exec(url.pathname);
   if(url.origin!==self.location.origin||url.search||url.hash||!match||match[1]!==source.revision||!PWA_CONTENT_HASHES[match[2]])continue;
   const list=sources.get(match[2])||[];
   list.push({...source,key});sources.set(match[2],list);
  }
 }
 return sources;
}
async function readExactContent(response,bytes){
 if(!response.body)return null;
 const reader=response.body.getReader(),result=new Uint8Array(bytes);let offset=0,complete=false;
 try{
  for(;;){const {done,value}=await reader.read();if(done){complete=offset===bytes;break;}
   if(offset+value.byteLength>bytes)return null;
   result.set(value,offset);offset+=value.byteLength;
  }
  return complete?result:null;
 }finally{if(!complete)await reader.cancel().catch(()=>{});reader.releaseLock();}
}
async function reuseHistoricalContent(url){
 const identity=currentContentIdentity(url);
 if(!identity||!self.crypto?.subtle)return null;
 // Demand-driven, bounded inventory; no periodic work or network. A failed
 // inventory is retryable; eviction after enumeration simply causes a miss.
 historicalContentSources??=collectHistoricalContentSources().catch(()=>{historicalContentSources=null;return new Map();});
 const sources=(await historicalContentSources).get(identity.relative)||[];
 for(const source of sources){
  try{
   const saved=await caches.match(source.key,{cacheName:source.name});
   const oldUrl=new URL(source.key.url);
   if(!validReaderShellAsset(oldUrl,saved,source.revision,source.build))continue;
   const policy=saved.headers.get('Cache-Control')||'';
   if(!/(?:^|,)\s*public\s*(?:,|$)/i.test(policy)||/(?:^|,)\s*(?:private|no-store|no-cache)\b/i.test(policy))continue;
   const bytes=await readExactContent(saved,identity.bytes);if(!bytes)continue;
   const digest=new Uint8Array(await self.crypto.subtle.digest('SHA-256',bytes));
   if(Array.from(digest,value=>value.toString(16).padStart(2,'0')).join('')!==identity.hash)continue;
   // Do not replay old URL, CSP, encoding, Vary, or release headers. The
   // bytes are now proven identical to this release's public asset.
   const type=identity.relative.endsWith('.css')?'text/css':identity.relative.endsWith('.html')?'text/html':'text/javascript';
   return new Response(bytes,{headers:{'Content-Type':type+'; charset=utf-8','Cache-Control':'public, max-age=31536000, immutable',
    'X-TXT-Reader-Asset-Build':BUILD,'X-TXT-Reader-Asset-Revision':STATIC_ASSET_REVISION,'X-Content-Type-Options':'nosniff'}});
  }catch{} // An evicted, unreadable, or corrupt candidate is a normal miss.
 }
 return null;
}
async function seedLocalContent(cache,paths,present,check){
 if(!self.crypto?.subtle)return;
 let cursor=0,stopped=false;
 const results=await Promise.allSettled(Array.from({length:Math.min(3,paths.length)},async()=>{
  try{while(!stopped&&cursor<paths.length){
   const file=paths[cursor++],key=localCacheKey(file);
   if(present.has(key.url)||!currentContentIdentity(new URL(key.url)))continue;
   await check();if(stopped)return;
   const asset=await reuseHistoricalContent(new URL(key.url));
   if(!asset)continue;
   await check();if(stopped)return;
   // A failed quota write must not mark the path present or publish readiness.
   await cache.put(key,asset);present.add(key.url);
  }}catch(error){stopped=true;throw error;}
 }));
 const failure=results.find(result=>result.status==='rejected');if(failure)throw failure.reason;
}

async function cacheLocalResource(cache,pathname){
 const url=new URL(pathname,self.location.origin);
 if(url.origin!==self.location.origin||!(['/local-library.html','/local-reader.html','/service-worker-register.js'].includes(url.pathname)||url.pathname.startsWith('/local-assets/'+STATIC_ASSET_REVISION+'/')))throw new Error('허용되지 않은 로컬 앱 파일입니다.');
 const key=localCacheKey(url.href);
 if(url.pathname.startsWith('/local-assets/'+STATIC_ASSET_REVISION+'/')){
  const critical=localLibraryEntryPath(url.pathname)||LOCAL_READER_CORE.includes(url.pathname);
  const existing=await cache.match(key);
  if(validLocalAssetResponse(url,existing)&&(!critical||(await existing.text()).trim()))return;
  if(existing)await cache.delete(key);
  await cacheFirstLocalAsset(new Request(url.href,{credentials:'same-origin'}),'',cache);
  const saved=await cache.match(key);
  if(!validLocalAssetResponse(url,saved))throw new Error('로컬 앱 파일을 저장하지 못했습니다: '+url.pathname);
  if(critical&&!(await saved.text()).trim()){
   await cache.delete(key);
   throw new Error('로컬 앱 파일을 저장하지 못했습니다: '+url.pathname);
  }
  return;
 }
 const existing=await cache.match(key);
 const document=isLocalDocumentPath(url.pathname);
 const valid=response=>document
  ? validLocalDocument(response,BUILD,STATIC_ASSET_REVISION)
  : validLocalCoordinator(url,response,STATIC_ASSET_REVISION);
 if(valid(existing)&&(await existing.text()).trim())return;
 if(existing)await cache.delete(key);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),OFFLINE_ASSET_TIMEOUT_MS);
 try{
  const asset=document?await fetch(new Request(url.href,{credentials:'same-origin'}),{cache:'no-store',signal:controller.signal})
   :await fetchLocalCoordinator(BUILD,STATIC_ASSET_REVISION,controller.signal);
  if(!valid(asset)||asset.type!=='basic'||new URL(asset.url).pathname!==url.pathname||!(await asset.clone().text()).trim())throw new Error('로컬 앱 파일을 저장하지 못했습니다: '+url.pathname);
  await cache.put(key,asset);
 }finally{clearTimeout(timer);}
}
async function installLocalPack(cache,pack,files,reload=false){
 const url=new URL(`/local-assets/${STATIC_ASSET_REVISION}/scripts/offline-packs/${pack.name}`,self.location.origin);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),OFFLINE_PACK_TIMEOUT_MS);
 try{
  const response=await fetch(url,{credentials:'omit',cache:reload?'reload':'default',redirect:'error',priority:'low',signal:controller.signal});
  if(!response.ok||response.type!=='basic'||response.url!==url.href
    ||!/^application\/json(?:;|$)/i.test(response.headers.get('Content-Type')||''))throw new Error('Invalid offline pack response');
  const reader=response.body.getReader();
  const bytes=new Uint8Array(pack.bytes);
  let length=0;
  try{
   for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    if(length+value.length>bytes.length)throw new Error('Offline pack exceeds its size');
    bytes.set(value,length);length+=value.length;
   }
  }catch(error){void reader.cancel().catch(()=>{});throw error;}
  finally{reader.releaseLock();}
  if(length!==bytes.length)throw new Error('Offline pack is incomplete');
  const digest=new Uint8Array(await self.crypto.subtle.digest('SHA-256',bytes));
  if(Array.from(digest,value=>value.toString(16).padStart(2,'0')).join('')!==pack.sha256)throw new Error('Offline pack checksum mismatch');
  const bodies=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!Array.isArray(bodies)||bodies.length!==pack.count||bodies.some(body=>typeof body!=='string'||!body.length))throw new Error('Invalid offline pack entries');
  for(const index of files){
   const file=LOCAL_PACK_FILES[pack.start+index];
   const type=file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'text/javascript';
   await cache.put(localCacheKey(file),new Response(bodies[index],{headers:{
    'Content-Type':type+'; charset=utf-8','Cache-Control':'public, max-age=31536000, immutable',
    'X-TXT-Reader-Asset-Build':BUILD,'X-TXT-Reader-Asset-Revision':STATIC_ASSET_REVISION,
    'X-Content-Type-Options':'nosniff'
   }}));
  }
 }finally{clearTimeout(timer);controller.abort();}
}

async function installLocalPacks(cache,paths,progress,check){
 if(!self.crypto?.subtle||!LOCAL_OFFLINE_PACKS.length)return new Set();
 const present=new Set((await cache.keys()).map(request=>request.url));
 const needed=new Set(paths),completed=new Set();
 await seedLocalContent(cache,paths,present,check);
 let cursor=0,stopped=false,repairCount=0,deltaRepairs=0;
 const workers=await Promise.allSettled(Array.from({length:2},async()=>{
  try{
   while(!stopped&&cursor<LOCAL_OFFLINE_PACKS.length){
    const pack=LOCAL_OFFLINE_PACKS[cursor++],missing=[];
    let neededCount=0;
    for(let index=0;index<pack.count;index++){
     const file=LOCAL_PACK_FILES[pack.start+index];
     if(present.has(localCacheKey(file).url))continue;
     missing.push(index);
     if(needed.has(file))neededCount++;
    }
    if(!neededCount)continue;
    // A mostly available pack needs only a few individual GETs. Bound the
    // delta path globally; cold setup still uses the existing batched packs.
    if(missing.length<pack.count&&neededCount<=LOCAL_PACK_REPAIR_LIMIT&&deltaRepairs+neededCount<=CONTENT_DELTA_REPAIR_LIMIT){deltaRepairs+=neededCount;continue;}
    await check();
    if(stopped)return;
    try{
     await installLocalPack(cache,pack,missing);
    }catch(firstError){
     if(firstError?.name==='QuotaExceededError')throw firstError;
     await check();
     if(stopped)return;
     try{
      // A proxy or the HTTP cache may have returned a stale or truncated pack.
      await installLocalPack(cache,pack,missing,true);
     }catch(error){
      if(error?.name==='QuotaExceededError')throw error;
      repairCount+=neededCount;
      // An unavailable pack must not turn a cold setup into hundreds of requests.
      if(repairCount>LOCAL_PACK_REPAIR_LIMIT)throw error;
      continue;
     }
    }
    for(const index of missing){
     const file=LOCAL_PACK_FILES[pack.start+index];
     if(needed.has(file))completed.add(file);
    }
    progress(completed.size);
   }
  }catch(error){stopped=true;throw error;}
 }));
 const failed=workers.find(result=>result.status==='rejected');
 if(failed)throw failed.reason;
 return completed;
}

async function cacheLocalResources(cache,paths,stage,check){
 let cursor=0,completed=0,failed=false;
 const total=paths.length;
 if(stage)publishLocalPreparationProgress(stage,0,total);
 if(stage){
  const packed=await installLocalPacks(cache,paths,count=>publishLocalPreparationProgress(stage,count,total),check);
  completed=packed.size;
  paths=paths.filter(path=>!packed.has(path));
 }
 const results=await Promise.allSettled(Array.from({length:Math.min(3,paths.length)},async()=>{
  try{
   while(!failed&&cursor<paths.length){
    const path=paths[cursor++];
    await check();
    if(failed)return;
    await cacheLocalResource(cache,path);
    completed++;
    if(stage && (completed===1 || completed%8===0 || completed===total))publishLocalPreparationProgress(stage,completed,total);
   }
  }
  catch(error){failed=true;throw error;}
 }));
 const failure=results.find(result=>result.status==='rejected');
 if(failure)throw failure.reason;
}

function postLocalPreparation(port,message){
 try{port.postMessage(message);}catch{}
}
function publishLocalPreparationProgress(stage,completed=0,total=0){
 localPreparationProgress={type:'progress',stage,completed,total};
 for(const port of localPreparationPorts)postLocalPreparation(port,localPreparationProgress);
}

async function prepareLocalLibrary(view,check){
 if(await checkLibraryBundleReady(LOCAL_APP_CACHE,view)){
  if((await view.libraryMarker())?.ok)return view;
  try{return await publishLocalReadyMarker(await view.open(),LOCAL_LIBRARY_READY,LOCAL_LIBRARY_CORE);}
  catch{
   // The shelf marker is optional if the actual files are still usable.
   view=localReadinessView();
   if(await checkLibraryBundleReady(LOCAL_APP_CACHE,view))return view;
  }
 }
 const cache=await view.open();
 if(await cache.delete(localCacheKey(LOCAL_LIBRARY_READY)))invalidateCurrentLocalReadiness();
 await cacheLocalResources(cache,LOCAL_LIBRARY_CORE,'library',check);
 const checked=localReadinessView();
 if(!await checkLocalPaths(checked,LOCAL_LIBRARY_CORE,LOCAL_LIBRARY_CORE.filter(localLibraryEntryPath))){
  throw new Error('오프라인 앱 준비를 완료하지 못했습니다. 온라인에서 다시 시도해 주세요.');
 }
 return publishLocalReadyMarker(await checked.open(),LOCAL_LIBRARY_READY,LOCAL_LIBRARY_CORE);
}
async function publishLocalReadyMarker(cache,path,requiredPaths){
 const key=localCacheKey(path);
 try{
  await cache.put(key,new Response('ready'));
  // Recheck the named cache after the write; its entries may have been evicted.
  const committed=localReadinessView();
  if(!(await caches.match(key,{cacheName:LOCAL_APP_CACHE}))?.ok||!await checkLocalPaths(committed,[path,...requiredPaths])){
   throw new Error('오프라인 앱 준비를 완료하지 못했습니다. 온라인에서 다시 시도해 주세요.');
  }
  return committed;
 }catch(error){
  await cache.delete(key).catch(()=>{});
  throw error;
 }finally{
  invalidateCurrentLocalReadiness();
 }
}
async function prepareLocalApp({automatic=false,retryPaused=true}={}){
 if(!automatic)localPreparationExplicit=true;
 if(localAppPreparation){
  try{return await localAppPreparation;}
  catch(error){
   if(error?.code!=='LOCAL_PREPARATION_PAUSED')throw error;
   // A foreground return can join a job that is already pausing. Retry
   // without promoting a passive request to explicit/background work.
   if(automatic){
    if(!retryPaused||!self.clients?.matchAll||!await self.clients.matchAll({type:'window'}).then(windows=>windows.some(client=>client.visibilityState!=='hidden'),()=>false))throw error;
    return prepareLocalApp({automatic:true,retryPaused:false});
   }
   return prepareLocalApp();
  }
 }
 let visibilityCheck,checkedAt=0;
 const check=async()=>{
  if(localPreparationExplicit||!self.clients?.matchAll)return;
  if(!visibilityCheck||Date.now()-checkedAt>=500){
   checkedAt=Date.now();
   visibilityCheck=self.clients.matchAll({type:'window'}).then(windows=>windows.some(client=>client.visibilityState!=='hidden'),()=>true);
  }
  if(!await visibilityCheck&&!localPreparationExplicit)throw Object.assign(new Error('오프라인 준비가 일시 중지되었습니다.'),{code:'LOCAL_PREPARATION_PAUSED'});
 };
 localAppPreparation=(async()=>{
  await check();
  publishLocalPreparationProgress('checking');
  const view=await prepareLocalLibrary(localReadinessView(),check);
  if(await checkLocalAppReady(view))return{ready:true,libraryReady:true};
  await check();
  publishLocalPreparationProgress('reader');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);let manifest;
  try{const response=await fetch('/local-offline-assets.json?v='+BUILD,{cache:'no-store',signal:controller.signal});if(!response.ok||response.redirected)throw new Error('로컬 앱 목록을 불러오지 못했습니다.');manifest=await response.json();}finally{clearTimeout(timer);}
   if(!localInventoryMatches(manifest,BUILD,STATIC_ASSET_REVISION))throw new Error('로컬 앱 버전이 일치하지 않습니다.');
  const files=[...new Set(manifest.files.filter(path=>!optionalLocalLanguage(path)))];
  const cache=await caches.open(LOCAL_APP_CACHE);
  const libraryPaths=new Set(LOCAL_LIBRARY_CORE),readerEntryPaths=new Set(LOCAL_READER_CORE.filter(file=>file!=='/service-worker-register.js'));
  const required=new Map(files.map(path=>[path,localCacheKey(path).url]));
  if([...libraryPaths,...readerEntryPaths].some(path=>!required.has(path)))throw new Error('로컬 앱 버전이 일치하지 않습니다.');
  if(await cache.delete(localCacheKey(LOCAL_APP_READY)))invalidateCurrentLocalReadiness();
  const present=new Set((await cache.keys()).map(request=>request.url));
  // The shelf stage has already verified shared files. Retry any that were
  // evicted between stages, and still validate the reader's entry points.
  await cacheLocalResources(cache,files.filter(path=>readerEntryPaths.has(path)||!libraryPaths.has(path)||!present.has(required.get(path))),'reader',check);
  await check();
  // Store the current language rather than every unused dictionary. A failed
  // optional translation must not prevent reading a locally stored novel.
  const language=await readOfflineLanguage();
  await Promise.allSettled(manifest.files.filter(path=>optionalLocalLanguage(path)&&path.endsWith('/'+language+'.mjs')).map(path=>cacheLocalResource(cache,path)));
  publishLocalPreparationProgress('verifying');
  const checked=localReadinessView();
  const entries=[...new Set([...LOCAL_READER_CORE,...LOCAL_LIBRARY_CORE.filter(localLibraryEntryPath)])];
  if(!await checkLocalPaths(checked,files,entries))throw new Error('오프라인 앱 준비를 완료하지 못했습니다. 온라인에서 다시 시도해 주세요.');
  const verifiedCache=await checked.open();
  await verifiedCache.put(localCacheKey(LOCAL_APP_INVENTORY),Response.json({build:BUILD,revision:STATIC_ASSET_REVISION,files}));
  await publishLocalReadyMarker(verifiedCache,LOCAL_APP_READY,[LOCAL_APP_INVENTORY,...files]);
  return{ready:true,libraryReady:true};
 })().finally(()=>{localAppPreparation=null;localPreparationExplicit=false;localPreparationProgress=null;});return localAppPreparation;
}
// Explicit recovery may open a cached, matching local entry when an optional
// deferred file is missing. It never marks the bundle ready or mixes revisions.
async function recoverLocalLibraryDocument(){
 const names=[LOCAL_APP_CACHE,...previousLocalBundles(await caches.keys())];
 for(const name of names){
  const parts=localBundleParts(name);if(!parts||Number(parts.build.slice(9))<1142)continue;
  const cache=await caches.open(name),document=await cache.match(localCacheKey('/local-library.html'));
  if(!validLocalDocument(document,parts.build,parts.revision))continue;
  const entry='/local-assets/'+parts.revision+'/scripts/rebuild/local/library-shell-entry.mjs',saved=await cache.match(localCacheKey(entry));
  if(!saved?.ok||invalidExecutableResponse(new URL(entry,self.location.origin),saved)||!(await saved.clone().text()).trim())continue;
  const html=await document.text();if(!html.includes(entry))continue;
  const headers=new Headers(document.headers);headers.delete('Content-Length');headers.delete('Content-Encoding');headers.set('Cache-Control','no-store');headers.set('X-TXT-Reader-Local-Recovery','partial');
  return new Response(html,{status:200,headers});
 }
 return null;
}
async function localNavigation(request){
 const path=new URL(request.url).pathname;
 if(!['/local-library.html','/local-reader.html'].includes(path))return null;
 if(path==='/local-library.html'){
  const name=await availableLibraryBundle();
  if(name){
   const saved=await caches.match(localCacheKey(path),{cacheName:name}).catch(()=>null);
   const {build,revision}=localBundleParts(name);
   if(validLocalDocument(saved,build,revision))return saved;
  }
  return new URL(request.url).searchParams.get('recover')==='1'?recoverLocalLibraryDocument():null;
 }
 // Keep a reader inside its own complete bundle; never combine builds.
 if(await localAppReady()){
  const saved=await caches.match(localCacheKey(path),{cacheName:LOCAL_APP_CACHE}).catch(()=>null);
  if(validLocalDocument(saved,BUILD,STATIC_ASSET_REVISION))return saved;
 }
 for(const name of previousLocalBundles(await caches.keys())){
  const reader=await historicalLocalReader(name);
  if(reader)return reader;
 }
 return null;
}
async function historicalLocalReader(name){
  const parts=localBundleParts(name),view=localReadinessView(name,parts.build,parts.revision);
  try{
   const cache=await view.open();
   const inventory=await cachedLocalInventory(cache,parts.build,parts.revision);
   if(!inventory)return null;
   const keys=await view.keys();
   if(!inventory.files.every(p=>optionalLocalLanguage(p)||keys.has(localCacheKey(p).url)))return null;
   const path='/local-reader.html';
    const reader=await cache.match(localCacheKey(path));
   if(!validLocalDocument(reader,parts.build,parts.revision)||!(await reader.clone().text()).trim())return null;
    const core=await Promise.all(LOCAL_READER_CORE.filter(p=>p!==path).map(p=>view.inspect(p.replaceAll(STATIC_ASSET_REVISION,parts.revision))));
   if(core.some(ok=>!ok))return null;
    localBundleCaches.set(parts.revision,name);
    return reader;
  }catch{}
  return null;
}
async function prunePreviousLocalBundles(names){
 const previous=previousLocalBundles(names);
 if(previous.length<=2)return;
 const keep=new Set(previous.slice(0,2));
 let shelf='',reader='';
 for(const name of previous){
  if(!shelf&&await libraryBundleReady(name))shelf=name;
  if(!reader&&await historicalLocalReader(name))reader=name;
  if(shelf&&reader)break;
 }
 if(shelf)keep.add(shelf);
 if(reader)keep.add(reader);
 await Promise.allSettled(previous.filter(name=>!keep.has(name)).map(name=>caches.delete(name)));
}
const offlinePreparations = new Map();
const CLIENT_STATE_CACHE = 'txt-reader-client-build-state-v1';
const CLIENT_STATE_RECORD_URL = '/__txt_reader_client_build_state_v1__.json';
const CLIENT_STATE_SCHEMA_VERSION = 1;
const CLIENT_STATE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const CLIENT_STATE_MAX_RECORDS = 256;
const CLIENT_STATE_CLEANUP_INTERVAL = 32;
const CLIENT_BUILD_HANDSHAKE_WAIT_MS = 1500;
const ONLINE_ENTRY_HANDSHAKE_WAIT_MS = 45000;
const NAVIGATION_RESPONSE_TIMEOUT_MS = 60000;
const OFFLINE_ASSET_TIMEOUT_MS = 90000;
const OFFLINE_PACK_TIMEOUT_MS = 180000;
const OFFLINE_URL = `/offline.html?v=${BUILD}`;
const V675_OFFLINE_DUAL_FAILURE_PASS = 'v675-offline-dual-failure-pass';
const STATIC_CACHE_MAX_ENTRIES = 512;
const STATIC_CACHE_TRIM_ACCOUNTING_PASS = 'v707-service-worker-static-cache-trim-accounting-pass';
const LEGACY_CLIENT_RELOAD_GRACE_MS = 3000;
const clientBuildStates = new Map();
const clientStateWaiters = new Map();
let clientStatesLoaded = false;
let clientStateLoadPromise = null;
let clientStateWriteTail = Promise.resolve();
let clientStateRevision = 0;
let persistedClientStateRevision = 0;
let navigationStateWrites = 0;
let automaticLocalAppPreparationStarted = false;
let staticCacheEntryCount = null;
let staticCacheCountPromise = null;
const staticCacheFills = new Map();
const localAssetFills = new Map();
const STATIC_CACHE_FILL_MAX_PENDING = 64;
const PRECACHE_URLS = Object.freeze([
  OFFLINE_URL,
  `/styles/login.css?v=${BUILD}`,
  '/icon/icon-192.png?v=rebuild-v1222&brand=munloom',
  `/icon/favicon-32x32.png?v=${BUILD}&brand=munloom`
]);

function now() { return Date.now(); }
function stateRecordRequest() {
  return new Request(new URL(CLIENT_STATE_RECORD_URL, self.location.origin).toString(), { method:'GET', credentials:'same-origin' });
}
function normalizeClientState(value = {}) {
  const status = ['current','stale','deferred','unknown'].includes(String(value.status || '')) ? String(value.status) : 'unknown';
  return {
    status,
    build:String(value.build || ''),
    ...(/^[a-f0-9]{12}$/.test(value.revision || '') ? { revision:value.revision } : {}),
    ...(value.local===true ? { local:true } : {}),
    ...(value.offlineReader===true ? { offlineReader:true } : {}),
    updatedAt:Number(value.updatedAt) || now()
  };
}
function clientStateSnapshot() {
  const clients = {};
  for (const [clientId, state] of clientBuildStates) clients[clientId] = normalizeClientState(state);
  return { schemaVersion:CLIENT_STATE_SCHEMA_VERSION, activeBuild:BUILD, updatedAt:new Date().toISOString(), clients };
}
async function loadClientBuildStates() {
  if (clientStatesLoaded) return clientBuildStates;
  if (clientStateLoadPromise) return clientStateLoadPromise;
  clientStateLoadPromise = (async () => {
    try {
      const cache = await caches.open(CLIENT_STATE_CACHE);
      const response = await cache.match(stateRecordRequest());
      if (response) {
        const payload = await response.json().catch(() => null);
        if (payload && Number(payload.schemaVersion) === CLIENT_STATE_SCHEMA_VERSION && payload.clients && typeof payload.clients === 'object') {
          for (const [clientId, rawState] of Object.entries(payload.clients)) {
            const id = String(clientId || '');
            if (id && !clientBuildStates.has(id)) clientBuildStates.set(id, normalizeClientState(rawState));
          }
        }
      }
    } catch (_error) {
      // Unknown remains fail-closed when the state record cannot be read.
    }
    clientStatesLoaded = true;
    return clientBuildStates;
  })().finally(() => { clientStateLoadPromise = null; });
  return clientStateLoadPromise;
}
function persistClientBuildStates() {
  if (clientStateRevision === persistedClientStateRevision) return Promise.resolve();
  const write = async () => {
    await loadClientBuildStates();
    if (clientStateRevision === persistedClientStateRevision) return;
    const cache = await caches.open(CLIENT_STATE_CACHE);
    const revision = clientStateRevision;
    const payload = JSON.stringify(clientStateSnapshot());
    await cache.put(stateRecordRequest(), new Response(payload, {
      status:200,
      headers:{ 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' }
    }));
    persistedClientStateRevision = revision;
  };
  clientStateWriteTail = clientStateWriteTail.catch(() => {}).then(write);
  return clientStateWriteTail;
}
function setClientBuildStateNow(clientId, state = {}) {
  const id = String(clientId || '');
  if (!id) return false;
  const normalized = normalizeClientState(state);
  const previous = clientBuildStates.get(id);
  if (previous?.status === normalized.status && previous.build === normalized.build
    && previous.revision === normalized.revision && previous.local === normalized.local
    && previous.offlineReader === normalized.offlineReader) return false;
  clientBuildStates.set(id, normalized);
  clientStateRevision++;
  const waiters = clientStateWaiters.get(id);
  if (waiters && waiters.size) {
    for (const notify of Array.from(waiters)) {
      try { notify(normalized); } catch (_error) {}
    }
  }
  return true;
}
function removeClientBuildState(id) {
  if (!clientBuildStates.delete(id)) return false;
  clientStateRevision++;
  return true;
}
function waitForCurrentClientBuild(clientId, timeoutMs = CLIENT_BUILD_HANDSHAKE_WAIT_MS) {
  const id = String(clientId || '');
  if (!id) return Promise.resolve(null);
  const immediate = clientBuildStates.get(id);
  if (immediate && immediate.status === 'current' && immediate.build === BUILD) return Promise.resolve(immediate);
  return new Promise(resolve => {
    let settled = false;
    const waiters = clientStateWaiters.get(id) || new Set();
    const finish = state => {
      if (settled) return;
      if (state && (state.status !== 'current' || state.build !== BUILD)) return;
      settled = true;
      clearTimeout(timer);
      waiters.delete(finish);
      if (!waiters.size) clientStateWaiters.delete(id);
      resolve(state || null);
    };
    waiters.add(finish);
    clientStateWaiters.set(id, waiters);
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      waiters.delete(finish);
      if (!waiters.size) clientStateWaiters.delete(id);
      resolve(null);
    }, Math.max(0, Number(timeoutMs) || 0));
    const latest = clientBuildStates.get(id);
    if (latest && latest.status === 'current' && latest.build === BUILD) finish(latest);
  });
}
async function setClientBuildState(clientId, state = {}) {
  if (!clientId) return false;
  const changed = setClientBuildStateNow(clientId, state);
  await persistClientBuildStates();
  return changed;
}
async function getClientBuildState(clientId) {
  await loadClientBuildStates();
  return clientBuildStates.get(String(clientId || '')) || null;
}
async function cleanupClientBuildStates(activeClients = null) {
  await loadClientBuildStates();
  const list = Array.isArray(activeClients)
    ? activeClients
    : await self.clients.matchAll({ type:'window', includeUncontrolled:true }).catch(() => []);
  const activeIds = new Set(list.map(client => String(client && client.id || '')).filter(Boolean));
  const cutoff = now() - CLIENT_STATE_RETENTION_MS;
  let changed = false;
  for (const [clientId, state] of clientBuildStates) {
    if (!activeIds.has(clientId) && Number(state.updatedAt || 0) < cutoff) {
      removeClientBuildState(clientId);
      changed = true;
    }
  }
  if (clientBuildStates.size > CLIENT_STATE_MAX_RECORDS) {
    const removable = Array.from(clientBuildStates.entries())
      .filter(([clientId]) => !activeIds.has(clientId))
      .sort((left,right) => Number(left[1] && left[1].updatedAt || 0) - Number(right[1] && right[1].updatedAt || 0));
    while (clientBuildStates.size > CLIENT_STATE_MAX_RECORDS && removable.length) {
      const [clientId] = removable.shift();
      removeClientBuildState(clientId);
      changed = true;
    }
  }
  if (changed) await persistClientBuildStates();
  return changed;
}

async function removeReplacedClientState(replacesClientId, nextClientId) {
  const previousId = String(replacesClientId || '');
  const currentId = String(nextClientId || '');
  if (!previousId || previousId === currentId) return false;
  await loadClientBuildStates();
  const removed = removeClientBuildState(previousId);
  const waiters = clientStateWaiters.get(previousId);
  if (waiters) {
    for (const notify of Array.from(waiters)) {
      try { notify(null); } catch (_error) {}
    }
    clientStateWaiters.delete(previousId);
  }
  return removed;
}

async function precacheStaticAssets(cache, urls = PRECACHE_URLS, concurrency = 3) {
  const list = Array.from(urls || []);
  let cursor = 0;
  const worker = async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= list.length) return;
      const url = list[index];
      const request = new Request(url, { method:'GET', credentials:'same-origin', cache:'reload' });
      const response = await fetch(request);
      if (!response || !response.ok || response.type !== 'basic' || response.redirected) throw new Error(`precache failed: ${url}`);
      await cache.put(normalizedStaticCacheRequest(request), response.clone());
    }
  };
  const width = Math.max(1, Math.min(Number(concurrency) || 1, list.length || 1));
  await Promise.all(Array.from({ length:width }, () => worker()));
  return { count:list.length, concurrency:width, pass:PRECACHE_BOUNDED_CONCURRENCY_PASS };
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    await precacheStaticAssets(cache, PRECACHE_URLS, 3);
    // Local app preparation starts after the server shelf boots or when the
    // local shelf requests it. Only the offline notice needs install-time assets.
    await trimStaticCache(cache);
    await loadClientBuildStates();
  })());
});

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function markStaleClient(clientId, options = {}) {
  const build=String(options.build||'unknown');
  const previous=clientBuildStates.get(clientId);
  return setClientBuildState(clientId, {
    status:options.deferred ? 'deferred' : 'stale',
    build,
    revision:previous?.build===build?previous.revision:undefined,
    local:previous?.local,
    updatedAt:now()
  });
}

async function notifyReloadRequired(client, source = 'service-worker-activated') {
  if (!client) return;
  try {
    client.postMessage({
      type:'TXT_READER_RELOAD_REQUIRED',
      source,
      activeBuild:BUILD,
      pass:TXT_READER_MULTI_TAB_UPDATE_PASS
    });
  } catch (_error) {}
}

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await loadClientBuildStates();
    // Old build caches are isolated by name. Cleanup failure must not strand a
    // server that has already atomically switched its active release pointer.
    // Unknown client state is fail-closed, so bookkeeping persistence is also
    // auxiliary to activation rather than a reason to reject the new worker.
    try {
      const names = await caches.keys();
      // Keep the two preceding builds while open tabs can still be using
      // their already cached lazy modules. Bound retention across upgrades.
      const previous = names.filter(name => /^txt-reader-static-rebuild-v\d+(?:-[a-f0-9]{12})?$/.test(name) && name !== STATIC_CACHE).reverse()
        .sort((a, b) => Number(b.match(/rebuild-v(\d+)/)?.[1] || 0) - Number(a.match(/rebuild-v(\d+)/)?.[1] || 0));
      await Promise.allSettled(previous.slice(2).map(name => caches.delete(name)));
      await prunePreviousServerShells(names);
      await prunePreviousLocalBundles(names);
    } catch (_error) {}

    const existing = await self.clients.matchAll({ type:'window', includeUncontrolled:true }).catch(() => []);
    for (const client of existing) {
      const previous = clientBuildStates.get(client.id);
      setClientBuildStateNow(client.id, {
        status:'deferred',
        build:/^rebuild-v\d+$/.test(String(previous?.build || '')) ? previous.build : 'unknown',
        revision:previous?.revision,
        local:previous?.local,
        updatedAt:now()
      });
    }
    try { await persistClientBuildStates(); } catch (_error) {}
    try { await cleanupClientBuildStates(existing); } catch (_error) {}
    try { await self.clients.claim(); } catch (_error) {}
    for (const client of existing) await notifyReloadRequired(client);

    // Wait for older coordinators to report their build. Never navigate a
    // sleeping client merely because a different tab applied the update.
    await sleep(LEGACY_CLIENT_RELOAD_GRACE_MS);
    const current = await self.clients.matchAll({ type:'window', includeUncontrolled:true }).catch(() => []);
    for (const client of current) {
      const state = await getClientBuildState(client.id);
      if (!state || state.status === 'current' || state.status === 'deferred') continue;
      await markStaleClient(client.id, { deferred:true, build:state.build });
    }
  })());
});

function isStaticAsset(url) {
  if (url.origin !== self.location.origin) return false;
  if(/^\/local-assets\/[a-f0-9]{12}\/(scripts|styles|fragments)\//.test(url.pathname))return true;
  if (/^\/asset-revisions\/[a-f0-9]{12}\/(scripts|styles|fragments)\//.test(url.pathname)) return true;
  if (url.pathname.startsWith('/api/')) return false;
  if (url.pathname === '/sw.js' || /^\/sw-rebuild-v\d+\.js$/.test(url.pathname)) return false;
  if (url.pathname.endsWith('.html') && !url.pathname.startsWith('/fragments/')) return false;
  return url.pathname.startsWith('/scripts/')
    || url.pathname.startsWith('/styles/')
    || url.pathname.startsWith('/fragments/')
    || url.pathname.startsWith('/icon/')
    || url.pathname.startsWith('/workers/')
    || url.pathname === '/manifest.json';
}

function isExecutableStaticAsset(url) {
  return url.pathname.startsWith('/scripts/')
    || url.pathname.startsWith('/fragments/')
    || url.pathname.startsWith('/workers/')
    || /\.(?:m?js|cjs|wasm|html)$/i.test(url.pathname);
}

function invalidExecutableResponse(url,response){
 if(!response||!isExecutableStaticAsset(url))return false;
 if(response.redirected)return true;
 return /\.(?:m?js|cjs|wasm)$/i.test(url.pathname)&&/^(?:text\/html|application\/(?:xhtml\+xml|json))(?:;|$)/i.test(response.headers?.get('Content-Type')||'');
}

function updateClientStateFromNavigation(response, clientId, local=false, offlineReader=false) {
  const id = String(clientId || '');
  if (!id) return false;
  const responseBuild = String(response && response.headers && response.headers.get('X-TXT-Reader-Build') || '');
  const revision = response?.headers?.get('X-TXT-Reader-Asset-Revision');
  if (responseBuild === BUILD) {
    // A current navigation proves which HTML build was returned, not that the
    // page coordinator actually executed. Keep the client fail-closed until
    // TXT_READER_CLIENT_BUILD_READY completes the explicit handshake.
    return setClientBuildStateNow(id, { status:'unknown', build:BUILD, revision, local, offlineReader, updatedAt:now() });
  } else if (/^rebuild-v\d+$/.test(responseBuild)) {
    return setClientBuildStateNow(id, { status:'stale', build:responseBuild, revision:local?revision:undefined, local, updatedAt:now() });
  } else {
    return setClientBuildStateNow(id, { status:'unknown', build:'', updatedAt:now() });
  }
}


// EXTRA_OFFLINE_LANGUAGES_START
const EXTRA_OFFLINE_LANGUAGES={
  "ar": {
    "title": "Munloom · غير متصل",
    "label": "غير متصل",
    "message": "تعذّر الاتصال بالخادم. يمكنك متابعة قراءة الروايات المجهّزة من ذاكرة القارئ المؤقتة دون اتصال.",
    "retry": "إعادة محاولة الاتصال"
  },
  "cs": {
    "title": "Munloom · Offline",
    "label": "OFFLINE",
    "message": "Nelze se připojit k serveru. Připravené romány lze dál číst v offline mezipaměti čtečky.",
    "retry": "Zkusit připojení znovu"
  },
  "de": {
    "title": "Munloom · Offline",
    "label": "OFFLINE",
    "message": "Keine Verbindung zum Server. Bereits vorbereitete Romane können Sie im Offline-Cache des Readers weiterlesen.",
    "retry": "Verbindung erneut versuchen"
  },
  "el": {
    "title": "Munloom · Εκτός σύνδεσης",
    "label": "ΕΚΤΟΣ ΣΥΝΔΕΣΗΣ",
    "message": "Αδυναμία σύνδεσης με τον διακομιστή. Τα προετοιμασμένα μυθιστορήματα παραμένουν διαθέσιμα στην κρυφή μνήμη εκτός σύνδεσης του αναγνώστη.",
    "retry": "Επανάληψη σύνδεσης"
  },
  "es": {
    "title": "Munloom · Sin conexión",
    "label": "SIN CONEXIÓN",
    "message": "No se puede conectar con el servidor. Las novelas ya preparadas se pueden seguir leyendo en la caché sin conexión del lector.",
    "retry": "Reintentar conexión"
  },
  "fr": {
    "title": "Munloom · Hors ligne",
    "label": "HORS LIGNE",
    "message": "Impossible de se connecter au serveur. Les romans déjà préparés restent lisibles dans le cache hors ligne du lecteur.",
    "retry": "Réessayer la connexion"
  },
  "hi": {
    "title": "Munloom · ऑफ़लाइन",
    "label": "ऑफ़लाइन",
    "message": "सर्वर से कनेक्ट नहीं हो सका। तैयार उपन्यास रीडर के ऑफ़लाइन कैश से पढ़े जा सकते हैं।",
    "retry": "फिर से कनेक्ट करें"
  },
  "id": {
    "title": "Munloom · Luring",
    "label": "LURING",
    "message": "Tidak dapat terhubung ke server. Novel yang telah disiapkan tetap dapat dibaca dari cache luring pembaca.",
    "retry": "Coba hubungkan lagi"
  },
  "it": {
    "title": "Munloom · Non in linea",
    "label": "OFFLINE",
    "message": "Impossibile connettersi al server. I romanzi già preparati restano leggibili nella cache offline del lettore.",
    "retry": "Riprova connessione"
  },
  "ms": {
    "title": "Munloom · Luar talian",
    "label": "LUAR TALIAN",
    "message": "Tidak dapat menyambung ke pelayan. Novel yang telah disediakan masih boleh dibaca daripada cache luar talian pembaca.",
    "retry": "Cuba sambung semula"
  },
  "nl": {
    "title": "Munloom · Offline",
    "label": "OFFLINE",
    "message": "Geen verbinding met de server. Voorbereide romans blijven leesbaar in de offlinecache van de lezer.",
    "retry": "Verbinding opnieuw proberen"
  },
  "pl": {
    "title": "Munloom · Offline",
    "label": "OFFLINE",
    "message": "Nie można połączyć się z serwerem. Przygotowane powieści można nadal czytać z pamięci podręcznej offline czytnika.",
    "retry": "Ponów połączenie"
  },
  "pt-br": {
    "title": "Munloom · Offline",
    "label": "OFFLINE",
    "message": "Não foi possível conectar ao servidor. Os romances já preparados continuam disponíveis no cache offline do leitor.",
    "retry": "Tentar conexão novamente"
  },
  "ro": {
    "title": "Munloom · Offline",
    "label": "OFFLINE",
    "message": "Conexiunea la server nu este disponibilă. Romanele pregătite pot fi citite în continuare din memoria cache offline a cititorului.",
    "retry": "Reîncearcă conexiunea"
  },
  "ru": {
    "title": "Munloom · Не в сети",
    "label": "НЕТ СЕТИ",
    "message": "Не удалось подключиться к серверу. Подготовленные романы можно продолжить читать из офлайн-кеша читалки.",
    "retry": "Повторить подключение"
  },
  "sv": {
    "title": "Munloom · Offline",
    "label": "OFFLINE",
    "message": "Det går inte att ansluta till servern. Förberedda romaner kan fortfarande läsas i läsarens offlinecache.",
    "retry": "Försök ansluta igen"
  },
  "th": {
    "title": "Munloom · ออฟไลน์",
    "label": "ออฟไลน์",
    "message": "ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์ได้ นิยายที่เตรียมไว้แล้วยังอ่านต่อได้จากแคชออฟไลน์ของโปรแกรมอ่าน",
    "retry": "ลองเชื่อมต่ออีกครั้ง"
  },
  "tr": {
    "title": "Munloom · Çevrimdışı",
    "label": "ÇEVRİMDIŞI",
    "message": "Sunucuya bağlanılamıyor. Hazırlanmış romanları okuyucunun çevrimdışı önbelleğinden okumaya devam edebilirsiniz.",
    "retry": "Bağlantıyı yeniden dene"
  },
  "uk": {
    "title": "Munloom · Поза мережею",
    "label": "НЕМАЄ МЕРЕЖІ",
    "message": "Не вдалося підключитися до сервера. Підготовлені романи можна й далі читати з офлайн-кешу читалки.",
    "retry": "Повторити підключення"
  },
  "vi": {
    "title": "Munloom · Ngoại tuyến",
    "label": "NGOẠI TUYẾN",
    "message": "Không thể kết nối với máy chủ. Các tiểu thuyết đã chuẩn bị vẫn có thể đọc từ bộ nhớ đệm ngoại tuyến của trình đọc.",
    "retry": "Thử kết nối lại"
  }
};
// EXTRA_OFFLINE_LANGUAGES_END
const OFFLINE_LANGUAGE_RECORD='/__txt_reader_offline_language.json';
let offlineLanguage='',offlineLanguageWrite=Promise.resolve();
function saveOfflineLanguage(language){
  if(!['ko','en','ja','zh-cn','zh-tw',...Object.keys(EXTRA_OFFLINE_LANGUAGES)].includes(language)||offlineLanguage===language)return offlineLanguageWrite;
  offlineLanguage=language;
  offlineLanguageWrite=offlineLanguageWrite.catch(()=>{}).then(async()=>{
    const cache=await caches.open(CLIENT_STATE_CACHE);
    await cache.put(new Request(new URL(OFFLINE_LANGUAGE_RECORD,self.location.origin)),new Response(JSON.stringify({language}),{headers:{'Content-Type':'application/json'}}));
  }).catch(error=>{if(offlineLanguage===language)offlineLanguage='';throw error;});
  return offlineLanguageWrite;
}
async function readOfflineLanguage(){
  if(offlineLanguage)return offlineLanguage;
  try{const cache=await caches.open(CLIENT_STATE_CACHE),record=await cache.match(new URL(OFFLINE_LANGUAGE_RECORD,self.location.origin).href),value=record?await record.json():null;if(['ko','en','ja','zh-cn','zh-tw',...Object.keys(EXTRA_OFFLINE_LANGUAGES)].includes(value?.language))offlineLanguage=value.language;}catch{}
  return offlineLanguage||'ko';
}
self.addEventListener('message',event=>{if(event.data?.type==='TXT_READER_SITE_LANGUAGE'&&['ko','en','ja','zh-cn','zh-tw',...Object.keys(EXTRA_OFFLINE_LANGUAGES)].includes(event.data.language))event.waitUntil(saveOfflineLanguage(event.data.language).catch(()=>{}));});

function escapeOfflineText(value){return String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
async function getOfflineNavigationResponse({ libraryUnavailable = false, serverLibraryReturn = false } = {}) {
  const retryPath=serverLibraryReturn?'/library.html?from=local-library':'/library.html';
  try {
    const cached = await caches.match(normalizedStaticCacheRequest(new Request(new URL(OFFLINE_URL,self.location.origin))), { cacheName: STATIC_CACHE });
    if (cached) {
      const language=await readOfflineLanguage();
      let html=(await cached.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu,'');
      const labels=LOCAL_OFFLINE_LABELS[language]||LOCAL_OFFLINE_LABELS.en;
      if(serverLibraryReturn)html=html.replace('href="/library.html"','href="'+retryPath+'"');
      const localLink='<a class="btn-login" href="/local-library.html?recover=1">'+escapeOfflineText(labels.local)+'</a>';
      const localAnchor=/<a\b[^>]*href="\/local-library\.html(?:\?[^"]*)?"[^>]*>[\s\S]*?<\/a>/i;
      html=localAnchor.test(html)?html.replace(localAnchor,()=>localLink):html.replace('</main>',localLink+'</main>');
      if(libraryUnavailable||!await availableLibraryBundle().catch(()=>null))html=html.replace(/<div class="footer">/,()=>'<p class="offline-status">'+escapeOfflineText(labels.unready)+'</p><div class="footer">');
      if(language==='en')html=html.replace('<html lang="ko">','<html lang="en">').replace('Munloom · 오프라인','Munloom · Offline').replace('서버에 연결할 수 없습니다. 이미 준비된 작품은 리더의 오프라인 캐시에서 계속 읽을 수 있습니다.','Cannot connect to the server. Previously prepared works remain readable in the reader’s offline cache.').replace('연결 다시 시도','Retry connection');
      if(language==='ja')html=html.replace('<html lang="ko">','<html lang="ja">').replace('Munloom · 오프라인','Munloom · オフライン').replace('OFFLINE','オフライン').replace('서버에 연결할 수 없습니다. 이미 준비된 작품은 리더의 오프라인 캐시에서 계속 읽을 수 있습니다.','サーバーに接続できません。準備済みの作品は、リーダーのオフラインキャッシュから引き続き読むことができます。').replace('연결 다시 시도','接続を再試行');
      if(language==="zh-cn")html=html.replace('<html lang="ko">', '<html lang="zh-cn">').replace("Munloom · 오프라인","Munloom · 离线").replace("OFFLINE","离线").replace("서버에 연결할 수 없습니다. 이미 준비된 작품은 리더의 오프라인 캐시에서 계속 읽을 수 있습니다.","无法连接到服务器。已准备的作品可继续通过阅读器的离线缓存阅读。").replace("연결 다시 시도","重试连接");
      if(language==="zh-tw")html=html.replace('<html lang="ko">', '<html lang="zh-tw">').replace("Munloom · 오프라인","Munloom · 離線").replace("OFFLINE","離線").replace("서버에 연결할 수 없습니다. 이미 준비된 작품은 리더의 오프라인 캐시에서 계속 읽을 수 있습니다.","無法連線到伺服器。已準備的作品可繼續透過閱讀器的離線快取閱讀。").replace("연결 다시 시도","重試連線");
      const extra=EXTRA_OFFLINE_LANGUAGES[language];
      if(extra)html=html.replace('<html lang="ko">','<html lang="'+language+'">').replace('Munloom · 오프라인',extra.title).replace('OFFLINE',extra.label).replace('서버에 연결할 수 없습니다. 이미 준비된 작품은 리더의 오프라인 캐시에서 계속 읽을 수 있습니다.',extra.message).replace('연결 다시 시도',extra.retry);
      const headers=new Headers(cached.headers);headers.delete('Content-Length');headers.delete('Content-Encoding');
      return new Response(html,{status:cached.status,headers});
    }
  } catch (_error) {}
  const fallbackLanguage=await readOfflineLanguage();
  const message=EXTRA_OFFLINE_LANGUAGES[fallbackLanguage]?.message||(fallbackLanguage==='zh-cn'?'当前离线，无法连接服务器。':fallbackLanguage==='zh-tw'?'目前離線，無法連線至伺服器。':fallbackLanguage==='ja'?'オフラインです。接続できません。':fallbackLanguage==='en'?'Offline. Unable to connect.':'오프라인 상태입니다.');
  const labels=LOCAL_OFFLINE_LABELS[fallbackLanguage]||LOCAL_OFFLINE_LABELS.en;
  const retry=EXTRA_OFFLINE_LANGUAGES[fallbackLanguage]?.retry||(fallbackLanguage==='ko'?'연결 다시 시도':'Retry connection');
  return new Response('<!doctype html><html lang="'+escapeOfflineText(fallbackLanguage)+'"><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><title>Munloom · Offline</title><style>body{margin:0;padding:24px;min-height:100dvh;box-sizing:border-box;display:grid;place-items:center;background:#111;color:#eee;font:16px/1.6 system-ui}main{max-width:540px;width:100%}a{display:block;padding:14px;margin-top:12px;border-radius:12px;background:#24ce72;color:#06130a;text-align:center;font-weight:700;text-decoration:none;overflow-wrap:anywhere}</style><main><h1>Munloom</h1><p>'+escapeOfflineText(message)+'</p><a href="'+retryPath+'">'+escapeOfflineText(retry)+'</a><a href="/local-library.html?recover=1">'+escapeOfflineText(labels.local)+'</a><p>'+escapeOfflineText(labels.unready)+'</p></main></html>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",'X-TXT-Reader-Offline-Fallback':V675_OFFLINE_DUAL_FAILURE_PASS}});
}

function isReaderShellPath(path) { return ['/site.html','/mobile.html','/library.html'].includes(path); }
const READER_SHELL_MAX_ASSETS=480;
function readerShellReceiptKey(path) {
  return new URL('/__txt_reader_offline_shell_v1__'+path,self.location.origin).href;
}
function readerShellEssentials(path,revision) {
  const library=path==='/library.html';
  const entry=library?'library-page.mjs':path==='/mobile.html'?'mobile.mjs':'site.mjs';
  const base=`/asset-revisions/${revision}/scripts/rebuild/`;
  const files=['/service-worker-register.js',library?'/fragments/library-shell.html':'/fragments/app-shell.html',base+entry];
  if(revision===STATIC_ASSET_REVISION)files.push(base+'bundles/reader-library-runtime.mjs');
  return files;
}
function validReaderShellResponse(response,url,expectedRevision=STATIC_ASSET_REVISION) {
  return response?.ok && !response.redirected && response.headers.get('X-TXT-Reader-Build')===BUILD
    && response.headers.get('X-TXT-Reader-Asset-Revision')===expectedRevision
    && /text\/html/i.test(response.headers.get('Content-Type')||'') && isReaderShellPath(new URL(url).pathname);
}
async function offlineReaderShell(request) {
  const url=new URL(request.url);
  if(!isReaderShellPath(url.pathname))return null;
  return caches.match(new URL(url.pathname,self.location.origin).href,{cacheName:READER_SHELL_CACHE}).catch(()=>null);
}
function previousServerShells(names) {
  const prefix=`txt-reader-offline-shell-${BUILD}-`;
  return names.filter(name=>name!==READER_SHELL_CACHE&&name.startsWith(prefix)&&/^[a-f0-9]{12}$/.test(name.slice(prefix.length))).reverse();
}
async function prunePreviousServerShells(names) {
  const previous=previousServerShells(names);
  const keep=new Set(previous.slice(0,2));
  if(previous.length>2){
    // HTML can be stored before preparation finishes. Keep a usable reader
    // even when the two most recent caches only contain partial resources.
    const readyPaths=new Set();
    for(const cacheName of previous){
      for(const path of ['/site.html','/mobile.html']){
        if(!readyPaths.has(path)&&await savedServerReader(path,cacheName)){keep.add(cacheName);readyPaths.add(path);}
      }
      if(readyPaths.size===2)break;
    }
  }
  const discard=names.filter(name=>name.startsWith('txt-reader-offline-shell-')&&name!==READER_SHELL_CACHE&&!keep.has(name));
  await Promise.allSettled(discard.map(name=>caches.delete(name)));
}
async function historicalServerAsset(request,revision) {
  const url=new URL(request.url);
  const key=normalizedStaticCacheRequest(request);
  const names=[`txt-reader-offline-shell-${BUILD}-${revision}`,`${CACHE_PREFIX}${BUILD}-${revision}`];
  for(const cacheName of names){
    const saved=await caches.match(key,{cacheName}).catch(()=>null);
    if(validReaderShellAsset(url,saved,revision))return saved;
  }
  // A previous worker may have served the public module directly from its
  // local app cache, leaving no copy in the server-side static cache.
  return reuseSharedLocalAsset(url,revision,revision);
}
async function offlineServerReader(request) {
  const saved=await offlineReaderShell(request);
  const current=validReaderShellResponse(saved,request.url)?saved:null;
  const path=new URL(request.url).pathname;
  if(!['/site.html','/mobile.html'].includes(path))return current;
  if(current&&await savedServerReader(path,READER_SHELL_CACHE,current))return current;
  for(const cacheName of previousServerShells(await caches.keys())){
    const saved=await savedServerReader(path,cacheName);
    if(saved)return saved;
  }
  return null;
}
async function readerShellReceipt(cache,path,revision,saved){
 const response=await cache.match(readerShellReceiptKey(path));
 const record=await response?.json().catch(()=>null);
 if(record?.build!==BUILD||record.revision!==revision||record.etag!==(saved.headers.get('ETag')||'')
  ||!Array.isArray(record.files)||record.files.length>READER_SHELL_MAX_ASSETS)return null;
 return record;
}
async function verifyReaderShellReceipt(cache,path,revision,saved,record,checkAllAssets=false){
 const required=new Set(record.files);
 const essentials=readerShellEssentials(path,revision).map(file=>new URL(file,self.location.origin));
 if(!essentials.every(file=>required.has(file.href)))return false;
 const keys=new Set((await cache.keys()).map(request=>request.url));
 if(!record.files.every(file=>keys.has(file)))return false;
 const checks=await Promise.all([
  saved.clone().text().then(html=>!!html.trim()),
  ...essentials.map(async file=>{
   const asset=await cache.match(file.href);
   return validReaderShellAsset(file,asset,revision)&&!!(await asset.text()).trim();
  })
 ]);
 if(!checks.every(Boolean))return false;
 if(!checkAllAssets)return true;
 // Reuse the dependency inventory, but still repair missing/wrong MIME assets.
 // Check the main boot module body as well, without rereading every dependency.
 let cursor=0,valid=true;
 await Promise.all(Array.from({length:Math.min(8,record.files.length)},async()=>{
  while(valid&&cursor<record.files.length){
   const url=new URL(record.files[cursor++]);
   const asset=await cache.match(url.href);
   if(!validReaderShellAsset(url,asset,revision)
     ||url.pathname.endsWith('/scripts/rebuild/main.mjs')&&!(await asset.text()).trim())valid=false;
  }
 }));
 return valid;
}
async function savedServerReader(path,cacheName,response) {
  const url=new URL(path,self.location.origin);
  const revision=cacheName.slice(-12);
  const saved=response||await caches.match(url.href,{cacheName}).catch(()=>null);
  if(!validReaderShellResponse(saved,url.href,revision))return null;
  try {
    const cache=await caches.open(cacheName);
    const record=await readerShellReceipt(cache,path,revision,saved);
    if(record)return await verifyReaderShellReceipt(cache,path,revision,saved,record)?saved:null;
    // Older releases saved the assets without an inventory. Follow the
    // cached entry graph once so a present entry cannot hide an evicted import.
    const {queue,seen,enqueue}=readerShellAssetQueue(revision);
    let selfContained=true;
    const html=await saved.clone().text();
    if(!html.trim())return null;
    readerShellEssentials(path,revision).forEach(file=>enqueue(file));
    enqueueReaderShellDocument(html,enqueue);
    while(queue.length){
      const batch=await Promise.all(queue.splice(0,3).map(async href=>{
        const assetUrl=new URL(href);
        let asset=await cache.match(href);
        if(!validReaderShellAsset(assetUrl,asset,revision)&&cacheName===READER_SHELL_CACHE){
          // A current page can also have all of its boot assets in the normal
          // cache. Historical pages may only use their own retained bundle.
          const cacheName=assetUrl.pathname==='/service-worker-register.js'?LOCAL_APP_CACHE:STATIC_CACHE;
          asset=await caches.match(href,{cacheName});
          selfContained=false;
        }
        if(!validReaderShellAsset(assetUrl,asset,revision))return false;
        if(readerShellTextAsset(assetUrl)){
          const text=await asset.text();
          if(!text.trim())return false;
          if(readerShellScanAsset(assetUrl))enqueueReaderShellDependencies(text,assetUrl,enqueue);
        }
        return true;
      }));
      if(batch.some(available=>!available))return null;
    }
    if(selfContained)await saveReaderShellReceipt(cache,path,revision,saved,seen).catch(()=>{});
    return saved;
  } catch {
    return null;
  }
}
async function reuseReaderShell(request,signal){
 const url=new URL(request.url);
 if(url.origin!==self.location.origin||!isReaderShellPath(url.pathname)||request.cache==='reload'||request.cache==='no-cache'||request.cache==='no-store'
  ||['entry_reload','library_boot_retry','library_secondary_retry'].some(key=>url.searchParams.has(key))
  ||(requestedBuild(url)&&requestedBuild(url)!==BUILD))return null;
 const cached=await offlineReaderShell(request);
 if(!validReaderShellResponse(cached,request.url))return null;
 // Same auth/owner redirect and release routing as GET, without an HTML body.
 // Keep this check live: the generic cached screen never establishes a session.
 const controller=new AbortController();
 const cancel=()=>controller.abort();
 if(signal?.aborted)return null;
 signal?.addEventListener('abort',cancel,{once:true});
 const timer=setTimeout(cancel,1500);
 let checked;
 try {
  checked=await fetch(request.url,{method:'HEAD',credentials:'same-origin',mode:'same-origin',redirect:'manual',cache:'no-store',signal:controller.signal});
 } catch {
  return null;
 } finally {
  clearTimeout(timer);
  signal?.removeEventListener('abort',cancel);
 }
 if(!checked.ok||checked.redirected||checked.type==='opaqueredirect'
  ||checked.headers.get('X-TXT-Reader-Build')!==BUILD
  ||checked.headers.get('X-TXT-Reader-Asset-Revision')!==STATIC_ASSET_REVISION
  ||!/text\/html/i.test(checked.headers.get('Content-Type')||''))return null;
 const before=cached.headers.get('ETag'),after=checked.headers.get('ETag');
 if(before&&after&&before!==after)return null;
 const headers=new Headers(cached.headers);
 // CacheStorage exposes decoded bytes; do not retain transport encodings on
 // the synthetic response. Revalidation remains explicit and account-free.
 headers.delete('Content-Encoding');headers.delete('Content-Length');headers.delete('Set-Cookie');
 headers.set('Cache-Control','no-store');headers.set('X-TXT-Reader-Shell-Cache','validated');
 return new Response(cached.body,{status:200,headers});
}
function cssResourceReferences(text,url){
 if(!new URL(url).pathname.endsWith('.css'))return [];
 return [...text.matchAll(/url\(\s*["']?([^\s)'";]+)["']?\s*\)/g)].map(match=>match[1]).filter(value=>!value.startsWith('data:'));
}
function readerShellAssetQueue(expectedRevision) {
  const queue=[],seen=new Set();
  function enqueue(value,base=self.location.origin) {
    let url;
    try { url=new URL(value,base); } catch { return; }
    if(url.origin!==self.location.origin||!(isStaticAsset(url)||url.pathname==='/service-worker-register.js'))return;
    if(requestedBuild(url)&&requestedBuild(url)!==BUILD)return;
    const revision=/^\/(?:asset-revisions|local-assets)\/([a-f0-9]{12})\//.exec(url.pathname)?.[1];
    if(revision&&revision!==expectedRevision)return;
    url.hash='';url.search='';
    if(seen.has(url.href))return;
    if(seen.size>=READER_SHELL_MAX_ASSETS)throw new Error('오프라인 화면의 저장 항목 한도를 초과했습니다.');
    seen.add(url.href);queue.push(url.href);
  }
  return {queue,seen,enqueue};
}
function enqueueReaderShellDocument(html,enqueue) {
  for(const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/g))enqueue(match[1]);
}
function readerShellScanAsset(url) {
  return /\.(?:m?js|css)$/.test(url.pathname);
}
function readerShellTextAsset(url) {
  return readerShellScanAsset(url)||url.pathname.endsWith('.html');
}
function enqueueReaderShellDependencies(text,url,enqueue) {
  const dynamic=/\/(?:main|features\/reader)\.mjs$/.test(url.pathname) ||
    url.pathname.includes('/scripts/rebuild/bundles/');
  for(const match of text.matchAll(/(?:\bfrom\s*|\bimport\s*(\(\s*)?)["']([^"']+)["']/g)){
    if(match[1]&&!dynamic)continue;
    if(match[2].startsWith('.'))enqueue(match[2],url);
  }
  for(const value of cssResourceReferences(text,url))enqueue(value,url);
}
function saveReaderShellReceipt(cache,path,revision,document,assets) {
  return cache.put(readerShellReceiptKey(path),Response.json({
    build:BUILD,revision,etag:document.headers.get('ETag')||'',files:[...assets]
  }));
}
function validReaderShellAsset(url,response,expectedRevision=STATIC_ASSET_REVISION,expectedBuild=BUILD) {
  if(response?.status!==200||response.redirected||response.type==='opaque'
    ||response.headers.get('X-TXT-Reader-Reload-Required')==='1')return false;
  if(response.url){
    const source=new URL(response.url);
    if(source.origin!==url.origin||source.pathname!==url.pathname)return false;
  }
  const build=response.headers.get('X-TXT-Reader-Build');
  const assetBuild=response.headers.get('X-TXT-Reader-Asset-Build');
  const revision=response.headers.get('X-TXT-Reader-Asset-Revision');
  return (!build||build===expectedBuild)&&(!assetBuild||assetBuild===expectedBuild)&&(!revision||revision===expectedRevision)
    && validStaticAssetType(url,response);
}
async function prepareReaderShell(event,data,job) {
  const check=()=>{if(job.signal.aborted)throw new DOMException('Aborted','AbortError');};
  const download=async(url,init,consume)=>{
    check();const controller=new AbortController(),abort=()=>controller.abort();
    job.signal.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(()=>controller.abort(new DOMException('오프라인 화면 파일 다운로드 시간이 초과되었습니다.','TimeoutError')),OFFLINE_ASSET_TIMEOUT_MS);
    try{
      const response=await fetch(url,{...init,signal:controller.signal});
      return await consume(response);
    }catch(error){
      if(controller.signal.aborted){check();throw controller.signal.reason;}
      controller.abort();
      throw error;
    }
    finally{clearTimeout(timer);job.signal.removeEventListener('abort',abort);}
  };
  const state=await getClientBuildState(String(event.source?.id||''));
  if(data.build!==BUILD||state?.status!=='current'||state.build!==BUILD||(state.revision&&state.revision!==STATIC_ASSET_REVISION))
    throw new Error('페이지 버전이 변경되었습니다. 새로 열고 다시 준비해 주세요.');
  const path=String(data.path||'');
  if(!isReaderShellPath(path))throw new Error('리더에서 오프라인 준비를 실행해 주세요.');
  const cache=await caches.open(READER_SHELL_CACHE);
  const {queue,seen,enqueue}=readerShellAssetQueue(STATIC_ASSET_REVISION);
  const {response,html}=await download(path,{credentials:'same-origin',cache:'no-store'},async response=>{
    if(!validReaderShellResponse(response,new URL(path,self.location.origin)))throw new Error('리더 화면을 저장하지 못했습니다. 로그인을 확인해 주세요.');
    const html=await response.clone().text();
    if(!html.trim())throw new Error('리더 화면을 저장하지 못했습니다. 로그인을 확인해 주세요.');
    return {response,html};
  });
  // Only generic static HTML is cached: account data is loaded via scoped APIs/IDB.
  readerShellEssentials(path,STATIC_ASSET_REVISION).forEach(file=>enqueue(file));
  for(const value of (Array.isArray(data.resources)?data.resources:[]).slice(0,2048))enqueue(value);
  enqueueReaderShellDocument(html,enqueue);
  const documentKey=new URL(path,self.location.origin).href;
  const saved=await cache.match(documentKey);
  if(response.headers.get('ETag')&&response.headers.get('ETag')===saved?.headers.get('ETag')
    &&validReaderShellResponse(saved,documentKey)){
    const record=await readerShellReceipt(cache,path,STATIC_ASSET_REVISION,saved);
    if(record){
      const recorded=new Set(record.files);
      if(queue.every(file=>recorded.has(file))&&await verifyReaderShellReceipt(cache,path,STATIC_ASSET_REVISION,saved,record,true)){
        check();
        return {count:record.files.length,reused:true};
      }
    }
  }
  let count=0;
  while(queue.length){
    check();
    const batch=queue.splice(0,3);
    await Promise.all(batch.map(async href=>{
      const url=new URL(href);
      const request=new Request(url,{credentials:'same-origin'});
      const useAsset=async(asset,save)=>{
        check();
        if(readerShellTextAsset(url)){
          const text=await (save?asset.clone():asset).text();
          check();
          if(!text.trim())return false;
          if(readerShellScanAsset(url))enqueueReaderShellDependencies(text,url,enqueue);
        }
        if(save)await cache.put(request,asset);
        count++;
        return true;
      };
      const cached=await cache.match(request);
      if(validReaderShellAsset(url,cached)&&await useAsset(cached,false))return;
      const shared=await caches.match(request,{cacheName:STATIC_CACHE});
      if(validReaderShellAsset(url,shared)&&await useAsset(shared,true))return;
      const local=await reuseSharedLocalAsset(url,STATIC_ASSET_REVISION);
      if(local&&await useAsset(local,true))return;
      const historical=await reuseHistoricalContent(url);
      if(historical&&await useAsset(historical,true))return;
      await download(request,{cache:'no-store'},asset=>{
        if(!validReaderShellAsset(url,asset))throw new Error('오프라인 화면 구성 요소 저장에 실패했습니다. 다시 시도해 주세요.');
        return useAsset(asset,true).then(saved=>{
          if(!saved)throw new Error('오프라인 화면 구성 요소 저장에 실패했습니다. 다시 시도해 주세요.');
        });
      });
    }));
  }
  check();await cache.put(documentKey,response);
  check();await saveReaderShellReceipt(cache,path,STATIC_ASSET_REVISION,response,seen);
  check();
  // CacheStorage can evict a file or drop the entire cache during the writes.
  const receiptKey=readerShellReceiptKey(path);
  const receipt=await caches.match(receiptKey,{cacheName:READER_SHELL_CACHE});
  if(!receipt?.ok)throw new Error('오프라인 화면 구성 요소 저장에 실패했습니다. 다시 시도해 주세요.');
  const stored=new Set((await (await caches.open(READER_SHELL_CACHE)).keys()).map(request=>request.url));
  if([documentKey,receiptKey,...seen].some(file=>!stored.has(file)))throw new Error('오프라인 화면 구성 요소 저장에 실패했습니다. 다시 시도해 주세요.');
  check();
  return {count};
}
async function offlineLibraryNavigation(request){
 if(!['/','/index.html','/library.html'].includes(new URL(request.url).pathname))return null;
 const localUrl=new URL('/local-library.html',self.location.origin);
 if(await localNavigation(new Request(localUrl)).catch(()=>null))return Response.redirect(localUrl.href,302);
 return getOfflineNavigationResponse({libraryUnavailable:true});
}
async function networkFirstNavigation(request, clientId = '', replacesClientId = '') {
  const {pathname,searchParams}=new URL(request.url);
  const serverLibraryReturn=pathname==='/library.html'&&searchParams.get('from')==='local-library';
  const isLocalLibrary=pathname==='/local-library.html';
  const isLocalPage=isLocalLibrary||pathname==='/local-reader.html';
  // Ready local pages are served before attempting any network navigation.
  // The local reader is only offered if the complete reader bundle is ready.
  if(isLocalPage){
    const local=await localNavigation(request).catch(()=>null);
    if(local)return navigationResult(local,clientId,replacesClientId,true);
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new DOMException('navigation timeout', 'TimeoutError')), NAVIGATION_RESPONSE_TIMEOUT_MS);
  let response, shellWrite, offlineReader=false;
  async function offlineFallback(){
    if(serverLibraryReturn)return getOfflineNavigationResponse({serverLibraryReturn:true});
    if(!isLocalPage){
      const library=await offlineLibraryNavigation(request);
      if(library)return library;
      const saved=await offlineServerReader(request);
      if(saved){
        offlineReader=pathname==='/site.html'||pathname==='/mobile.html';
        return saved;
      }
    }
    return null;
  }
  try {
    // An explicit return needs a fresh server document and must not redirect
    // back to the local shelf when the server is unreachable.
    const reused = serverLibraryReturn ? null : await reuseReaderShell(request,controller.signal);
    response = reused || await fetch(request, { signal:controller.signal, ...(serverLibraryReturn ? {cache:'no-store'} : {}) });
    if(response.redirected&&response.url){const destination=new URL(response.url);if(destination.origin===self.location.origin&&['/login.html','/admin/users.html'].includes(destination.pathname))response=Response.redirect(destination.href,302);}
    if (response.status>=500) response=isLocalPage
      ? await getOfflineNavigationResponse({libraryUnavailable:isLocalLibrary})
      : await offlineFallback() || response;
    else if (!reused && validReaderShellResponse(response,request.url)) {
      // Stream HTML to the browser while persisting its offline copy.
      const copy = response.clone();
      const key = new URL(pathname, self.location.origin).href;
      shellWrite = caches.open(READER_SHELL_CACHE).then(cache => cache.put(key, copy)).catch(() => {});
    }
  } catch (_error) {
    response = await offlineFallback() || await getOfflineNavigationResponse({libraryUnavailable:isLocalLibrary});
  } finally {
    clearTimeout(timeout);
  }
  const result = navigationResult(response,clientId,replacesClientId,isLocalPage,offlineReader);
  if (shellWrite) result.stateTask = Promise.all([result.stateTask, shellWrite]).then(([state]) => state);
  return result;
}
function navigationResult(response,clientId,replacesClientId,local,offlineReader=false) {
  // The in-memory state must be fail-closed before executable requests from
  // this navigation arrive. Durable bookkeeping is auxiliary and must never
  // turn an otherwise valid online/offline navigation into a network error.
  const stateChanged = updateClientStateFromNavigation(response, clientId, local, offlineReader);
  const stateTask = (async () => {
    const removedReplacedState = await removeReplacedClientState(replacesClientId, clientId);
    navigationStateWrites += 1;
    if (stateChanged || removedReplacedState) await persistClientBuildStates();
    if (removedReplacedState || navigationStateWrites % CLIENT_STATE_CLEANUP_INTERVAL === 0 || clientBuildStates.size > CLIENT_STATE_MAX_RECORDS) {
      await cleanupClientBuildStates();
    }
    return { ok:true, pass:TXT_READER_NAVIGATION_STATE_BEST_EFFORT_PASS };
  })().catch(error => ({
    ok:false,
    pass:TXT_READER_NAVIGATION_STATE_BEST_EFFORT_PASS,
    error:String(error && error.message || error || 'client state persistence failed')
  }));
  return { response, stateTask };
}

self.addEventListener('message', event => {
  const data = event && event.data || {};
  if (data.type === 'TXT_READER_LOCAL_PREPARATION_REVISION') {
    try { event.source?.postMessage({type:data.type,build:BUILD,revision:STATIC_ASSET_REVISION}); } catch {}
    return;
  }
  if(data.type==='TXT_READER_LOCAL_APP_STATUS'||data.type==='TXT_READER_PREPARE_LOCAL_APP'){
    event.waitUntil((data.type==='TXT_READER_PREPARE_LOCAL_APP'?prepareLocalApp({automatic:data.automatic===true}):localAppStatus()).then(value=>event.ports?.[0]?.postMessage(value),async error=>event.ports?.[0]?.postMessage({ready:false,libraryReady:await localLibraryReady(),error:error.message})));
    return;
  }
  if(data.type==='TXT_READER_CANCEL_OFFLINE'){
    const job=offlinePreparations.get(String(event.source?.id||''));
    if(job?.requestId===data.requestId)job.abort();
    return;
  }
  if (data.type==='TXT_READER_PREPARE_OFFLINE') {
    const id=String(event.source?.id||'');
    offlinePreparations.get(id)?.abort();
    if(!offlinePreparations.has(id)&&offlinePreparations.size>=4){event.ports?.[0]?.postMessage({ok:false,error:'다른 탭의 오프라인 준비가 끝난 뒤 다시 시도해 주세요.'});return;}
    const job=new AbortController();job.requestId=data.requestId;offlinePreparations.set(id,job);
    event.waitUntil(prepareReaderShell(event,data,job).then(result=>event.ports?.[0]?.postMessage({ok:true,...result}),error=>event.ports?.[0]?.postMessage({ok:false,error:error?.message||String(error)})).finally(()=>{job.abort();if(offlinePreparations.get(id)===job)offlinePreparations.delete(id);}));
    return;
  }
  if (data.type === 'TXT_READER_CLIENT_BUILD_READY') {
    const clientId = String(event.source && event.source.id || '');
    const task = (async () => {
      if (String(data.build || '') === BUILD) {
        // The in-memory gate is authoritative for this live worker. CacheStorage
        // persistence is best-effort: a full storage quota must not strand an
        // otherwise current page before its first ESM import.
        const previous=clientBuildStates.get(clientId)||await getClientBuildState(clientId);
        setClientBuildStateNow(clientId, { status:'current', build:BUILD, revision:previous?.build===BUILD?previous.revision:undefined, local:previous?.local,
          offlineReader:previous?.offlineReader, updatedAt:now() });
        try {
          event.source?.postMessage({type:'TXT_READER_CLIENT_BUILD_ACCEPTED',build:BUILD,revision:STATIC_ASSET_REVISION,
            ...(previous?.build===BUILD&&previous.offlineReader&&previous.revision?{offlineReaderRevision:previous.revision}:{}),
            pass:TXT_READER_MULTI_TAB_UPDATE_PASS});
        } catch (_error) {}
        // Avoid a large multi-file offline cache fill while the visible app
        // is still starting. The client requests preparation after the shelf
        // has finished rendering and been idle for a short period.
        await persistClientBuildStates().catch(() => null);
      } else {
        await markStaleClient(clientId, { deferred:true, build:data.build || 'unknown' });
        await notifyReloadRequired(event.source, 'client-build-mismatch');
      }
    })();
    event.waitUntil && event.waitUntil(task);
    return;
  }
  if (data.type === 'TXT_READER_CLIENT_BOOT_COMPLETE') {
    const port=event.ports?.[0];
    if (String(data.build || '') !== BUILD || automaticLocalAppPreparationStarted && !port) return;
    if (data.revision && data.revision !== STATIC_ASSET_REVISION) {
      if(port){
        postLocalPreparation(port,{type:'result',ready:false,revision:STATIC_ASSET_REVISION});
        port.close();
      }
      return;
    }
    const detach=()=>{
      if(port && localPreparationPorts.delete(port))port.close();
    };
    if(port){
      localPreparationPorts.add(port);
      port.onmessage=message=>{if(message.data?.type==='stop')detach();};
      if(localPreparationProgress)postLocalPreparation(port,localPreparationProgress);
    }
    automaticLocalAppPreparationStarted = true;
    event.waitUntil(prepareLocalApp({automatic:data.manual!==true}).then(value=>{
      if(localPreparationPorts.has(port))postLocalPreparation(port,{type:'result',ready:value.ready===true,revision:STATIC_ASSET_REVISION});
    },error=>{
      automaticLocalAppPreparationStarted=false;
      if(localPreparationPorts.has(port))postLocalPreparation(port,{type:'result',ready:false,paused:error?.code==='LOCAL_PREPARATION_PAUSED',revision:STATIC_ASSET_REVISION});
    }).finally(detach));
    return;
  }
  if (data.type === 'TXT_READER_RELOAD_DEFERRED') {
    const clientId = String(event.source && event.source.id || '');
    const task = markStaleClient(clientId, { deferred:true, build:data.build || 'unknown' });
    event.waitUntil && event.waitUntil(task);
    return;
  }
  if (data.type !== 'TXT_READER_SKIP_WAITING') return;
  event.waitUntil((async () => {
    let authorization = null;
    let activeBuild = '';
    let activeAssetRevision = '';
    try {
      const response = await fetch('/api/system-update/authorization', { method:'GET', credentials:'include', cache:'no-store' });
      authorization = await response.json().catch(() => null);
      if (authorization?.pass === TXT_READER_SYSTEM_UPDATE_PERMISSION_PASS && (response.ok || response.status === 401)) {
        activeBuild = authorization.activeBuild;
        activeAssetRevision = authorization.activeAssetRevision;
      } else if (response.status === 401) {
        // A local-only client has no session. The public health check can
        // confirm an active release without granting server update permission.
        const healthResponse = await fetch('/healthz', { credentials:'omit', cache:'no-store' });
        const health = healthResponse.ok ? await healthResponse.json().catch(() => null) : null;
        if (health?.ok === true && health.status === 'ok') {
          activeBuild = health.activeBuild;
          activeAssetRevision = health.activeAssetRevision;
        }
      }
      if (activeBuild === BUILD && activeAssetRevision === STATIC_ASSET_REVISION) {
        try { event.source && event.source.postMessage && event.source.postMessage({ type:'TXT_READER_SYSTEM_UPDATE_ACCEPTED', requestId:String(data.requestId || ''), pass:TXT_READER_SYSTEM_UPDATE_PERMISSION_PASS }); } catch (_error) {}
        await self.skipWaiting();
        return;
      }
    } catch (_error) {}
    try {
      const reason = !activeBuild ? authorization?.reason || 'authorization_unavailable'
        : activeBuild !== BUILD ? 'release_not_active' : 'release_revision_not_active';
      event.source && event.source.postMessage && event.source.postMessage({ type:'TXT_READER_SYSTEM_UPDATE_DENIED', reason, pass:TXT_READER_SYSTEM_UPDATE_PERMISSION_PASS });
    } catch (_error) {}
  })());
});

function requestedBuild(url) {
  const version = String(url.searchParams.get('v') || '');
  return /^rebuild-v\d+$/.test(version) ? version : '';
}

function normalizedStaticCacheRequest(request) {
  const url = new URL(request.url);
  url.search = '';
  url.hash = '';
  return new Request(url.toString(), { method:'GET', credentials:'same-origin' });
}

// Historical releases may use either the build-only cache name (v1024 and
// earlier) or a content-revisioned name. Retain deferred-tab cache lookup.
async function staticCacheNameForBuild(build) {
  if (build === BUILD) return STATIC_CACHE;
  const prefix = CACHE_PREFIX + build;
  const names = await caches.keys();
  return names.filter(name => name === prefix || (name.startsWith(prefix + '-') && /^[a-f0-9]{12}$/.test(name.slice(prefix.length + 1)))).at(-1) || prefix;
}

async function getStaticCacheEntryCount(cache) {
  if (Number.isFinite(staticCacheEntryCount)) return staticCacheEntryCount;
  if (staticCacheCountPromise) return staticCacheCountPromise;
  staticCacheCountPromise = cache.keys()
    .then(keys => {
      staticCacheEntryCount = keys.length;
      return staticCacheEntryCount;
    })
    .finally(() => { staticCacheCountPromise = null; });
  return staticCacheCountPromise;
}

async function trimStaticCache(cache) {
  const keys = await cache.keys();
  const excess = Math.max(0, keys.length - STATIC_CACHE_MAX_ENTRIES);
  for (let index = 0; index < excess; index += 1) await cache.delete(keys[index]);
  staticCacheEntryCount = Math.max(0, keys.length - excess);
  return staticCacheEntryCount;
}

async function blockExecutableRequest(clientId, reason, requested = '') {
  try {
    const client = await self.clients.get(String(clientId || ''));
    await notifyReloadRequired(client, reason || 'client-build-unconfirmed');
  } catch (_error) {}
  return new Response(JSON.stringify({ ok:false, error:'reload_required', activeBuild:BUILD, requestedBuild:requested || undefined }), {
    status:409,
    statusText:'Reload Required',
    headers:{
      'Content-Type':'application/json; charset=utf-8',
      'Cache-Control':'no-store',
      'X-TXT-Reader-Reload-Required':'1',
      'X-TXT-Reader-Build':BUILD
    }
  });
}

function waitForStaticCacheFill(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (handler, value) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', abort);
      handler(value);
    };
    const abort = () => finish(reject, signal.reason || new DOMException('Request aborted', 'AbortError'));
    signal.addEventListener('abort', abort, { once:true });
    promise.then(value => finish(resolve, value), error => finish(reject, error));
    if (signal.aborted) abort();
  });
}

function validStaticAssetType(url,response){
 const type=response.headers.get('Content-Type')||'';
 if(/\.(?:m?js|cjs)$/i.test(url.pathname))return /^(?:text|application)\/(?:javascript|ecmascript|x-javascript)(?:;|$)/i.test(type);
 if(/\.css$/i.test(url.pathname))return /^text\/css(?:;|$)/i.test(type);
 if(/\.html$/i.test(url.pathname))return /^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(type);
 if(/\.wasm$/i.test(url.pathname))return /^application\/wasm(?:;|$)/i.test(type);
 return !invalidExecutableResponse(url,response);
}

function validLocalAssetResponse(url,response,expectedRevision=STATIC_ASSET_REVISION){
 if(!response||response.status!==200||response.redirected||response.type==='opaque'||response.headers.get('X-TXT-Reader-Reload-Required')==='1')return false;
 const policy=response.headers.get('Cache-Control')||'';
 if(!/(?:^|,)\s*public\s*(?:,|$)/i.test(policy)||/(?:^|,)\s*(?:private|no-store|no-cache)\b/i.test(policy))return false;
 const builds=['X-TXT-Reader-Build','X-TXT-Reader-Asset-Build'].map(name=>response.headers.get(name)).filter(Boolean);
 if(!builds.length||builds.some(build=>build!==BUILD))return false;
 const revision=response.headers.get('X-TXT-Reader-Asset-Revision');
 if(revision&&revision!==expectedRevision)return false;
 if(response.url){const source=new URL(response.url);if(source.origin!==self.location.origin||source.pathname!==url.pathname)return false;}
 return validStaticAssetType(url,response);
}

async function cacheFirstLocalAsset(request,clientId='',providedCache=null){
 const check=()=>{if(request.signal?.aborted)throw request.signal.reason||new DOMException('Request aborted','AbortError');};check();
 const url=new URL(request.url),version=requestedBuild(url);
 if(version&&version!==BUILD)return blockExecutableRequest(clientId,'requested-build-mismatch',version);
 const key=normalizedStaticCacheRequest(request);
 let cache=providedCache,cached;
 try{cache||=await caches.open(LOCAL_APP_CACHE);cached=await cache.match(key);
  if(validLocalAssetResponse(url,cached))return cached;
  if(cached)await cache.delete(key);
 }catch{cache=null;} // Reading must remain usable if optional cache storage fails.
 check();
 let fill=localAssetFills.get(key.url),leader=false;
 if(fill?.controller.signal.aborted){localAssetFills.delete(key.url);fill=null;}
 if(!fill){
  leader=true;
  const entry={controller:new AbortController(),users:0,settled:false,promise:null};
  const timer=setTimeout(()=>entry.controller.abort(new DOMException('Local asset request timed out','TimeoutError')),OFFLINE_ASSET_TIMEOUT_MS);
  entry.promise=Promise.resolve().then(async()=>{
   const reused=await reuseHistoricalContent(url);
   if(entry.controller.signal.aborted)throw entry.controller.signal.reason;
   if(reused){if(cache)try{await cache.put(key,reused.clone());}catch{}return{response:reused,shareable:true};}
   const response=await fetch(request,{cache:'no-store',signal:entry.controller.signal});
   const builds=['X-TXT-Reader-Build','X-TXT-Reader-Asset-Build'].map(name=>response.headers.get(name)).filter(Boolean);
   if(response.ok&&(!builds.length||builds.some(build=>build!==BUILD)))return{response:await blockExecutableRequest(clientId,'local-asset-response-build-mismatch',builds[0]||''),shareable:false};
    const revision=response.headers.get('X-TXT-Reader-Asset-Revision');
    if(response.ok&&revision&&revision!==STATIC_ASSET_REVISION)return{response:await blockExecutableRequest(clientId,'local-asset-response-revision-mismatch',version),shareable:false};
   const source=response.url?new URL(response.url):null;
   if(response.type!=='basic'||!source||source.origin!==self.location.origin||source.pathname!==url.pathname||!validLocalAssetResponse(url,response))return{response,shareable:false};
   if(!(await response.clone().arrayBuffer()).byteLength)return{response,shareable:false};
   if(cache)try{await cache.put(key,response.clone());}catch{} // Quota failure must not discard a valid online response.
   return{response,shareable:true};
  }).finally(()=>{entry.settled=true;clearTimeout(timer);if(localAssetFills.get(key.url)===entry)localAssetFills.delete(key.url);});
  if(localAssetFills.size<STATIC_CACHE_FILL_MAX_PENDING)localAssetFills.set(key.url,entry);
  fill=entry;
 }
 fill.users++;
 try{
  const result=await waitForStaticCacheFill(fill.promise,request.signal);
  check();
  // Only a validated public response can be shared between callers. Each
  // caller gets its own body; error/private/redirect responses get a fresh read.
  if(!leader&&!result.shareable)return cacheFirstLocalAsset(request,clientId,cache);
  return result.response.clone();
 }finally{
  fill.users--;
  if(!fill.users&&!fill.settled){fill.controller.abort();if(localAssetFills.get(key.url)===fill)localAssetFills.delete(key.url);}
 }
}

async function reuseSharedLocalAsset(url,clientRevision,revision=STATIC_ASSET_REVISION){
 const prefix='/asset-revisions/'+revision+'/';
 const current=revision===STATIC_ASSET_REVISION;
 const fragment=current&&clientRevision===revision&&url.pathname.startsWith('/fragments/');
 if(url.origin!==self.location.origin||(!fragment&&!url.pathname.startsWith(prefix)))return null;
 const relative=fragment?url.pathname:url.pathname.slice(prefix.length-1);
 if(!SHARED_LOCAL_ASSETS.has('/local-assets/'+STATIC_ASSET_REVISION+relative))return null;
 const localPath='/local-assets/'+revision+relative;
 const local=await caches.match(localCacheKey(localPath),{cacheName:current?LOCAL_APP_CACHE:`txt-reader-local-app-${BUILD}-${revision}`}).catch(()=>null);
 if(!validLocalAssetResponse(new URL(localPath,self.location.origin),local,revision))return null;
 if(!current&&local.headers.get('X-TXT-Reader-Asset-Revision')!==revision)return null;
 // Preserve the requested module URL as the base for relative imports.
 const headers=new Headers(local.headers);
 headers.delete('Content-Encoding');headers.delete('Content-Length');
 headers.set('X-TXT-Reader-Shared-Offline-Asset','1');
 return new Response(local.body,{status:200,headers});
}

async function cacheFirstStatic(request, clientId = '') {
  const requestUrl = new URL(request.url);
  const requestBuild = requestedBuild(requestUrl);
  const requestRevision = /^\/asset-revisions\/([a-f0-9]{12})\//.exec(requestUrl.pathname)?.[1];
  const localRevision = localAssetRevision(requestUrl.pathname);
  const executable = isExecutableStaticAsset(requestUrl);
  let state = clientId ? await getClientBuildState(clientId) : null;
  // Pinned, public local-app assets are allowed independently of the account
  // reader's READY handshake: a local page must boot with no server access.
  // The revision still prevents accidentally mixing executable builds.
  if(localRevision){
    if(state?.local&&((state.revision&&state.revision!==localRevision)
      ||(requestBuild&&state.build&&state.build!==requestBuild))){
      return executable?blockExecutableRequest(clientId,'local-client-revision-mismatch',requestBuild):Response.error();
    }
    if(localRevision===STATIC_ASSET_REVISION)return cacheFirstLocalAsset(request,clientId);
    const saved=await previousLocalAsset(request,clientId,state);
    return saved||(executable?blockExecutableRequest(clientId,'historical-local-module-not-cached',requestBuild):Response.error());
  }
  if (state?.status === 'deferred' && /^rebuild-v\d+$/.test(state.build) && state.build !== BUILD) {
    if (requestBuild && requestBuild !== state.build && executable)
      return blockExecutableRequest(clientId, 'deferred-requested-build-mismatch', requestBuild);
    const cached = await caches.match(normalizedStaticCacheRequest(request), { cacheName:await staticCacheNameForBuild(state.build) });
    if (cached&&!invalidExecutableResponse(requestUrl,cached)) return cached;
    if (executable) return blockExecutableRequest(clientId, 'deferred-module-not-cached', requestBuild);
  }
  const deferredRevision=state?.status==='deferred'&&!state.local&&state.build===BUILD&&(state.revision||requestRevision);
  // This standalone failure UI must work even if the page's READY handshake fails.
  // Only its exact revision is authorized by the navigation, never the app modules.
  const entryGuard=state?.status==='unknown'&&state.build===BUILD&&requestRevision===STATIC_ASSET_REVISION
    &&state.revision===requestRevision&&requestUrl.pathname===`/asset-revisions/${requestRevision}/scripts/reader-entry-guard.js`;
  if (executable && !entryGuard && !(deferredRevision && deferredRevision!==STATIC_ASSET_REVISION)) {
    if (!state || state.status !== 'current' || state.build !== BUILD) {
      // The browser can request classic scripts before the coordinator finishes
      // downloading. Let entry requests wait for READY without allowing stale code.
      const referrer = new URL(request.referrer || self.location.origin, self.location.origin);
      const entryPage = request.referrer && referrer.origin === self.location.origin
        && /^\/(?:index\.html|login\.html|library(?:-rebuild-v\d+)?\.html|site\.html|mobile\.html|metadata\.html|admin\/users(?:-rebuild-v\d+)?\.html)?$/.test(referrer.pathname);
      state = await waitForCurrentClientBuild(clientId, entryPage ? ONLINE_ENTRY_HANDSHAKE_WAIT_MS : CLIENT_BUILD_HANDSHAKE_WAIT_MS);
    }
    if (!state || state.status !== 'current' || state.build !== BUILD) {
      return blockExecutableRequest(clientId, state ? `client-build-${state.status}` : 'client-build-unknown', requestBuild);
    }
  }
  if(executable&&requestBuild&&requestBuild!==BUILD)return blockExecutableRequest(clientId,'requested-build-mismatch',requestBuild);

  if(state?.build===BUILD&&!state.local){
    if(state.revision&&requestRevision&&state.revision!==requestRevision){
      return executable?blockExecutableRequest(clientId,'client-asset-revision-mismatch',requestBuild):Response.error();
    }
    const revision=state.revision||requestRevision;
    if(revision&&revision!==STATIC_ASSET_REVISION){
      const saved=await historicalServerAsset(request,revision);
      if(saved){
        const live=clientBuildStates.get(clientId);
        if(live?.revision&&live.revision!==revision){
          return executable?blockExecutableRequest(clientId,'client-asset-revision-mismatch',requestBuild):Response.error();
        }
        if(live&&!live.revision)setClientBuildStateNow(clientId,{...live,revision});
        return saved;
      }
      return executable?blockExecutableRequest(clientId,'historical-module-not-cached',requestBuild):Response.error();
    }
    if(requestRevision&&!state.revision)setClientBuildStateNow(clientId,{...state,revision:requestRevision});
  }

  // Non-executable assets may be forwarded with no-store during a transition.
  if (!executable && requestBuild && requestBuild !== BUILD) return fetch(request, { cache:'no-store' });

  const cache = await caches.open(STATIC_CACHE);
  const cacheRequest = normalizedStaticCacheRequest(request);
  let cached = await cache.match(cacheRequest);
  if(cached&&executable&&!validReaderShellAsset(requestUrl,cached)){
    await cache.delete(cacheRequest);staticCacheEntryCount=null;cached=null;
  }
  if (cached && validReaderShellAsset(requestUrl,cached)) return cached;
  const prepared=await caches.match(cacheRequest,{cacheName:READER_SHELL_CACHE});
  if(validReaderShellAsset(requestUrl,prepared)) return prepared;
  const local=await reuseSharedLocalAsset(requestUrl,state?.revision);
  if(local)return local;
  if(cached) return cached;
  const fillKey = cacheRequest.url;
  const pending = staticCacheFills.get(fillKey);
  if (pending) {
    try { await waitForStaticCacheFill(pending.promise, request.signal); }
    catch (error) {
      if (request.signal?.aborted || !pending.signal?.aborted) throw error;
    }
    const reused = await cache.match(cacheRequest);
    if (reused) return reused;
  }
  // Share the cache fill after each client's build validation. Bodies remain
  // independent, and an uncacheable response is never shared between clients.
  const load = (async () => {
    // Rebuild ESM imports are intentionally relative and therefore normally do
    // not carry the page's ?v= build query. On a new build-cache miss, bypass the
    // browser HTTP cache for executable assets so an old module body cannot seed
    // the current build-specific Service Worker cache.
    const historical=await reuseHistoricalContent(requestUrl);
    if(request.signal?.aborted)throw request.signal.reason||new DOMException('Request aborted','AbortError');
    if(historical){
      // Same eviction accounting as a network fill, but quota failure should
      // not discard an otherwise valid executable response.
      try{if(!await cache.match(cacheRequest)){
        await getStaticCacheEntryCount(cache);await cache.put(cacheRequest,historical.clone());
        staticCacheEntryCount=Math.max(0,Number(staticCacheEntryCount)||0)+1;
        if(staticCacheEntryCount>STATIC_CACHE_MAX_ENTRIES)await trimStaticCache(cache);
      }}catch{}
      return historical;
    }
    const response = executable
      ? await fetch(request, { cache:'no-store' })
      : await fetch(request);
    const responseUrl = response && response.url ? new URL(response.url) : null;
    const sameResource = !!(responseUrl && responseUrl.origin === self.location.origin && responseUrl.pathname === requestUrl.pathname);
    if (response && response.ok && response.type === 'basic' && !response.redirected && sameResource
      && (!executable || validReaderShellAsset(requestUrl,response))) {
      const filledWhileFetching = await cache.match(cacheRequest);
      if (!filledWhileFetching) {
        await getStaticCacheEntryCount(cache);
        await cache.put(cacheRequest, response.clone());
        staticCacheEntryCount = Math.max(0, Number(staticCacheEntryCount) || 0) + 1;
        if (staticCacheEntryCount > STATIC_CACHE_MAX_ENTRIES) await trimStaticCache(cache);
      }
    }
    return response;
  })();
  if (staticCacheFills.size < STATIC_CACHE_FILL_MAX_PENDING) staticCacheFills.set(fillKey, { promise:load, signal:request.signal });
  try { return await load; }
  finally { if (staticCacheFills.get(fillKey)?.promise === load) staticCacheFills.delete(fillKey); }
}

async function coordinatorForClient(request,clientId,build){
  const state=clientId?await getClientBuildState(clientId):null;
  const client=!state?.local&&clientId?await self.clients.get(clientId).catch(()=>null):null;
  const local=state?.local||client&&isLocalDocumentPath(new URL(client.url).pathname);
  const key=normalizedStaticCacheRequest(request);
  const url=new URL(request.url);
  async function cachedCoordinator(cacheName,revision){
    const response=await caches.match(key,{cacheName}).catch(()=>null);
    return validLocalCoordinator(url,response,revision)?response:null;
  }
  if(local){
    if(state?.local&&state.revision){
      if(state.build!==build)return Response.error();
      const pinned=`txt-reader-local-app-${build}-${state.revision}`;
      const response=await cachedCoordinator(pinned,state.revision);
      if(response)return response;
      // An older document must not fall through to another revision's script.
      if(pinned!==LOCAL_APP_CACHE)return Response.error();
      return fetchLocalCoordinator(build,state.revision,request.signal).catch(()=>Response.error());
    }else if(build===BUILD){
      const response=await cachedCoordinator(LOCAL_APP_CACHE,STATIC_ASSET_REVISION);
      if(response)return response;
    }else{
      for(const name of previousLocalBundles(await caches.keys())){
        if(localBundleParts(name).build!==build)continue;
        const response=await cachedCoordinator(name,localBundleParts(name).revision);
        if(response)return response;
      }
    }
  }else if(state?.build===BUILD&&build===BUILD&&state.revision&&state.revision!==STATIC_ASSET_REVISION){
    const saved=await historicalServerAsset(request,state.revision);
    if(saved)return saved;
    // A live reader may have arrived with HTML from the active server while
    // this controller still belongs to another revision. Bootstrap may reach
    // the server, while every application module remains revision-gated.
    if(!url.searchParams.has('entryBuild'))return Response.error();
    return fetch(request,{cache:'no-store'});
  }
  if(build!==BUILD)return fetch(request,{cache:'no-store'});
  if(state?.offlineReader && state.revision===STATIC_ASSET_REVISION){
    const saved=await cachedCoordinator(READER_SHELL_CACHE,STATIC_ASSET_REVISION);
    if(saved)return saved;
  }
  return fetch(request).catch(async()=>await cachedCoordinator(READER_SHELL_CACHE)||await cachedCoordinator(LOCAL_APP_CACHE)||Response.error());
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (!request || request.method !== 'GET') return;
  const url = new URL(request.url);
  const build=requestedBuild(url);
  if(url.origin===self.location.origin&&url.pathname==='/service-worker-register.js'){
    // Some cached local shelves inherited the online entry's bypass parameter.
    const referrer=new URL(request.referrer||self.location.origin,self.location.origin);
    const entryBuild=referrer.origin===self.location.origin&&
      (isLocalDocumentPath(referrer.pathname)||referrer.pathname==='/site.html'||referrer.pathname==='/mobile.html')
      ? url.searchParams.get('entryBuild') : '';
    const coordinatorBuild=build||(/^rebuild-v\d+$/.test(entryBuild)?entryBuild:'');
    if(coordinatorBuild){
      event.respondWith(coordinatorForClient(request,event.clientId,coordinatorBuild));
      return;
    }
  }
  if(url.origin===self.location.origin&&request.mode!=='navigate'&&['/local-library.html','/local-reader.html'].includes(url.pathname)){
    event.respondWith(caches.match(localCacheKey(url.href),{cacheName:LOCAL_APP_CACHE}).then(response=>response||fetch(request)));
    return;
  }
  if (request.mode === 'navigate') {
    const navigation = networkFirstNavigation(request, event.resultingClientId || event.clientId || '', event.replacesClientId || '');
    event.respondWith(navigation.then(result => result.response));
    if (typeof event.waitUntil === 'function') {
      event.waitUntil(navigation.then(result => result.stateTask).catch(() => null));
    }
    return;
  }
  if (isStaticAsset(url)) event.respondWith(cacheFirstStatic(request, event.clientId || event.resultingClientId || ''));
});
