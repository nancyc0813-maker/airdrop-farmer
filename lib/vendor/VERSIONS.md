# lib/vendor 第三方密码学套件（锁版本）

只放执行需要的 ESM 档，原样复制；唯一改动：①套件之间的 `import ... from '@noble/...'` 改成相对路径 ②副档名 `.js` → `.mjs`（线上更新只认 lib/**/*.mjs）③去掉 sourceMappingURL 注解。演算法程式码一个字没改。

取得方式：`npm pack <套件>@2.4.0`（npm 会核对 registry 的 sha512 integrity），另外 `npm install --ignore-scripts` 后 `npm audit signatures`：5 个套件 registry 签章与 provenance attestation 全部验证通过（2026-12-02）。维护者皆为 paulmillr（@noble／@scure 官方）。

授权：MIT，全文在 `LICENSES.mjs`。

## 套件与 tarball sha256

| 套件 | 版本 | tarball sha256 |
|---|---|---|
| @noble/curves | 2.4.0 | `55279c71b0201d6c0e58d0206d15825359e02a3932f326ba7b7909ac2d334aa9` |
| @noble/hashes | 2.4.0 | `e1946149b780017b2564fcc092cb01c04e1d7f20627d0296c17da8868f4436dc` |
| @scure/base | 2.4.0 | `2ba4feebe71cf6cc4bbcc89abce4bd09726f771f14649a536d97d2f20e8c8aec` |
| @scure/bip32 | 2.4.0 | `83a3ffe7f033a4ccbee6ff59bf470b12c485bb8217ebbf20fc72153626d7897b` |
| @scure/bip39 | 2.4.0 | `1bb104db8c58b59902096deae953c86c920b1da3dd8dcad3ba34c2fea14435f8` |

## 每个档案 sha256（原始档 → vendor 后）

| 档案 | 原始 sha256 | vendor 后 sha256 |
|---|---|---|
| noble-curves/abstract/curve.mjs | `dbaeee3b41ff47efb76b78e14170fe4dda7c7ecdc387c402f16c5118e0bac356` | `41cc9c47d1d9bf48f574dede92c24c54c06efff2819aee3013769ef592ea4289` |
| noble-curves/abstract/der.mjs | `7f80d698611b131368ecf732b8740bb97f72cd42fef77c4b0bb923e2e2d44159` | `05370ea7c957945044d1e5548d50b203097aacb2fa94bf1c288d175d7f2ddbc0` |
| noble-curves/abstract/fft.mjs | `a4b2ff7ca33f4acc85d61f0e83ec3303c3f6b38ecc19b20d0f6462d820e518cf` | `ae79d28018571ba72ec7b22896b2f7b80717711117746f4a8dc7b8646e2aebc5` |
| noble-curves/abstract/frost.mjs | `9a95f1fdf7e17b9d93a16049db675ee2967ed2a04cf59b1bd981d4662acbedf5` | `80ad8efea12528de161194b7448a476ac1e8f68764be774b67a7ac5bfb4dc86c` |
| noble-curves/abstract/hash-to-curve.mjs | `e3c97e7d0827b728b14e3311ed11d8e386d8a70d8fc77e0b9fd2a3090f19d955` | `6ea033678d0e39f6e6cd8d8af9ec7164ca31ee81d1324a574a0bfdfea340daa0` |
| noble-curves/abstract/modular.mjs | `9ced3aa10598277a735e54f7b61d88e929d565da884ba5385f9006ebb3b6aab2` | `d26dee396b8836718e0f507acdac5d66c3a536c5dfd9f4f1adf8f6a2650993bf` |
| noble-curves/abstract/weierstrass.mjs | `d007e949c0d5b912e8c54132983219c8ff8f69bda058a70563b5cc7a8783331c` | `910f8e191fb1dd566b34d22a1829b85788227c0100674877337e5e65c44918cc` |
| noble-curves/secp256k1.mjs | `b4e7383e0de5064cd200d22f21890bc8730ddaf987b1e989e5e24bbfaae5cf1f` | `82938ab38cb74fdf4d7f47bd40d195108a86212a7dcba330b375c1d6ff3ff34d` |
| noble-curves/utils.mjs | `be9ff86aef76419376e4d66cf01a134f3117f1f8dd62d81f1b79100145503367` | `6811d4543f2a39b4eefadff4db38dab90ca4622aac6183e07435d3b61042d252` |
| noble-hashes/_md.mjs | `60cf3010fda89e3e4d3f0e7ff1ce249e9c467f34b4fd41b6fd6101d9f69be763` | `5cb02b59b7a23c54de36904220a48989fbc91f856da09331bb74d3a6fa045a40` |
| noble-hashes/_u64.mjs | `b09da8c07fe8187c07649494cdb7cd0bcf13df90b506a9473d19e4d5f8c2e102` | `b09da8c07fe8187c07649494cdb7cd0bcf13df90b506a9473d19e4d5f8c2e102` |
| noble-hashes/hmac.mjs | `fec9f8f3aeda785ea2de91cc4c059d54ef98196261c026c43f48341007ae52c9` | `1177955a45381acbf03f44e4a9d7b3597b2fb1f6731509addb62b77d23d71451` |
| noble-hashes/legacy.mjs | `690553a41af2fdd1e32ff6b534ba8508e95f1861c09c2d62fe762b6b501e09be` | `a8e21b24f2ec5e29263b7e6766fcd7da6ab41abaf1741eae8e202df566847ce8` |
| noble-hashes/pbkdf2.mjs | `62b75b5465a89af052a80bdebe7e0383ba01648b12f64877ce285a2e9896c713` | `cc1aff186715e750d518ec5c41c06beefcef3cd8395ec612c660dcc0127f7b71` |
| noble-hashes/sha2.mjs | `471746bba6ec4c6238ca41358d1d3b40b6ff31cf3363f0b4d550c649c1a8e83b` | `e3c9da02ab3a203070dd4d1b6526e83d6997df7fd511aa64eb31ec2ca6d2af62` |
| noble-hashes/sha3.mjs | `9a81e1edb24eae27b335533220167609cfb58008c5690e140ce478acdc669f32` | `9796bdb239e9fabe479c5b4089faf11fe41ef4adaf6d4e306d3c553cd7f64f69` |
| noble-hashes/utils.mjs | `037ad49adb78168b6b699598fd33f85f7877456b1d28b4d032e2a1a16807947c` | `037ad49adb78168b6b699598fd33f85f7877456b1d28b4d032e2a1a16807947c` |
| noble-hashes/webcrypto.mjs | `83f476a634233b999ce6e6cd67dc03e64f07b8d5a826e67ad4a50c940d9ce7ee` | `babef52a7cf1f26b24b5939514c7b6a5edf7fb0f5ceb3cb30033afbcc8670fc2` |
| scure-base/index.mjs | `4bd334e6606db7216143c7bffbc5c00716d2c137744a0c48b51495fa6d05444a` | `4bd334e6606db7216143c7bffbc5c00716d2c137744a0c48b51495fa6d05444a` |
| scure-bip32/index.mjs | `2d8d9edde69fd62ea5d7aaefa80b0dbf2e93042afd38b9dcae2b029cf58fac44` | `fbab09adf44f86746d73158428b4750e5d1312fb444276966ce6194b98d2bf18` |
| scure-bip39/index.mjs | `c4c8b3e2a23cb8cc30babf2518518b6d7f6f1622b69e2ee6434b327896bdd4f8` | `c7c6e4375025a6227f70758f8c08ffc229d13ea519005cf92169b62f51d025cc` |
| scure-bip39/wordlists/english.mjs | `d87a52ebb094d166717691e624aea3a1bcd45dd04e6c7748e8edb7ae10f3c458` | `d87a52ebb094d166717691e624aea3a1bcd45dd04e6c7748e8edb7ae10f3c458` |

重新产生 vendor 后跑 `node test/wallet_unit.mjs`（测试向量）确认结果不变；升级时整批换新版本、重跑全部测试、更新本表。
