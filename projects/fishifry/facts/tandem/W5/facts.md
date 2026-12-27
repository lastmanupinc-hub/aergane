# W5 facts: provenance verdict (researched with the ruling bodies, read 2026-12-27)

Proof standard applied (F-0005): a state is settled only by a record that is signed, chains to the C2PA Trust List, is inside its validity period at the validation time, and is bound by hash to the exact bytes probed. A declaration that is not signed, or a signed record that fails any step, is named as evidence under NO_DETERMINISTIC_OUTCOME and settles nothing.

## Read from the agency, with its words

### C2PA, Content Credentials specification 2.5 ("2.5 - October 2026")
https://spec.c2pa.org/specifications/specifications/2.5/specs/C2PA_Specification.html (https://spec.c2pa.org/ redirects to the list of versions; 2.5 is the current one). HTTP 200, 1,468,438 bytes. "This work is licensed under a Creative Commons Attribution 4.0 International License."

- What a credential is and is not (introduction): "C2PA specifications DO NOT provide value judgements about whether a given set of provenance data is 'good' or 'bad,' merely whether the assertions included within can be validated as associated with the underlying asset, correctly formed, and free from tampering."
- Trust model: "The basis of making trust decisions in C2PA, our trust model, is the identity of the signer associated with the cryptographic signing key used to sign a claim in a C2PA Manifest."
- One store (14.5): "If there are multiple C2PA Manifest Stores embedded in an asset, they shall all be considered as invalid and the validation should treat this as if no manifests were located."
- Container (11): "The C2PA Manifest Store is a JUMBF (ISO 19566-5:2023) superbox."
- Signature form (12.3): "All digital signatures in C2PA structures shall be a COSE_Sign1_Tagged structure as defined in RFC 9052, section 4.2."
- RSA size (12.3, 13.5): "RSASSA-PSS requires RSA keys with a modulus length of at least 2048 bits." "If the algorithm field of the algorithm field of the certificate's subjectPublicKeyInfo is rsaEncryption or id-RSASSA-PSS, the modulus field of the parameters field shall have a length of at least 2048 bits."
- Credential in the signature (13.2): "Exactly one instance of an identity credential shall appear in the union of the protected and unprotected headers. COSE_Sign1_Tagged structures with no credentials, or two or more credentials, shall be rejected." "An exception is the case where the same X.509 certificate chain is present under both the string label x5chain and the integer label 33 ...; in that case the two labels shall be treated as a single credential."
- Trust list (13.4): "For the c2pa-kp-claimSigning (1.3.6.1.4.1.62558.2.1) EKU, the list of trust anchor configurations shall include, but need not be limited to, the signer trust anchor configurations provided by C2PA (i.e., the C2PA Trust List)."
- Chain (14.7): "If a chain of trust cannot be verified, the claim shall be rejected with a failure code of signingCredential.untrusted". "If validation of the signature fails, then the claim shall be rejected with a failure code of claimSignature.mismatch."
- Time (14.8): "If neither the sigTst nor the sigTst2 headers are present, or if at least one of them is present but their time stamp token does not satisfy the above requirements, then the C2PA Manifest is valid if the current time at validation is within the validity period of the signer's certificate and all CA certificates up to the trust anchor. ... If it is not, the C2PA Manifest shall be rejected with a failure code of claimSignature.outsideValidity." Also (10.3): "manifests without time stamps cease to be valid when the signing credential expires or becomes revoked." And: "a time-stamp in a C2PA Manifest is optional supplementary evidence: its only role is to let the validator substitute a trusted attested time for the current time".
- Hard binding (11, 14.10): "A standard C2PA Manifest shall contain exactly one hard binding to content assertion." "Validate that there is exactly one hard binding to content assertion - either a c2pa.hash.data, a c2pa.hash.boxes, a c2pa.hash.collection.data, a c2pa.hash.segment, c2pa.hash.bmff.v2 (deprecated), or a c2pa.hash.bmff.v3. If no such assertion is present, the manifest shall be rejected ... If there is more than one such assertion, the manifest shall be rejected".
- Bytes (14.5, 14.12): "If the hard binding does not match, it is unknown if that is because of (a) modification of the asset or (b) the wrong C2PA Manifest Store was located. Accordingly, the validator shall treat this as a non-matching hard binding and reject the manifest". "The hash shall be computed over the bytes of the asset, except for those specified in the exclusion range(s)." "A validator shall ensure that the data contained within the exclusion range containing the C2PA Manifest Store consists of only the C2PA Manifest Store and any appropriate padding (e.g., zero'd data) in clearly marked pad fields or free/skip boxes. If a validator encounters any data other than what is permitted, then the manifest shall be rejected".
- Actions, first action (14.10, 16.4.1.2): "Validate that a c2pa.created or c2pa.opened action is present in either the first actions assertion in created_assertions or the first actions assertion in gathered_assertions, and not both. If none is present, or if more than one is present, the manifest shall be rejected". "If the asset was created de novo (for example, as a result of performing a File → New operation in a creative tool, capturing a photo or video, or generating the media by a generative AI model), then the actions array in the first c2pa.actions assertion in the created_assertions array of the Claim shall have a c2pa.created action as its first element." "For all assets, a corresponding digitalSourceType field, with an appropriate value, shall be recorded with the c2pa.created action, to indicate the nature of the asset at its inception." "If the asset was created by opening an existing asset as a parentOf ingredient for editing, then the actions array ... shall have a c2pa.opened action as its first element. The claim generator shall also add a corresponding c2pa.ingredient.v3 assertion for the ingredient that was opened, and include a hashed-uri reference to it in the value of the ingredients field of its parameters object."
- Opened names its ingredient (14.10): "For c2pa.opened: Check that the ingredients field (or ingredient field for c2pa.actions) contains exactly one valid hashed URI, which resolves either to an ingredient assertion in the current manifest whose relationship field is parentOf, or to a redacted ingredient assertion in the current manifest ... If not, then the claim shall be rejected".
- Generative AI example (16.4.1.2): "A generative AI model generates a video in response to a text prompt. The resulting video asset's active manifest would have a c2pa.actions assertion starting with a c2pa.created action, itself having a value of http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia in the corresponding digitalSourceType field."
- Completeness (16.4.1.3): "If allActionsIncluded has a value of true, then the claim generator is stating that all actions performed on the asset are described in the actions assertion(s). If allActionsIncluded has a value of false, then the claim generator is stating that additional, unrecorded actions may have been performed. Manifest consumers should interpret an omitted allActionsIncluded field as indicating that additional, unrecorded actions may have been performed."
- Action meanings (16.4.1, Table 4): c2pa.created "The asset was first created or generated. This action applies equally to assets created by humans, captured by a camera, generated by AI, produced by other means, or any combination thereof." c2pa.opened "An existing asset was opened and is being set as the parentOf ingredient." c2pa.filtered "Changes to appearance with applied filters, styles, etc. This action is considered a perceptible transformation." c2pa.edited "Generalized actions that are editorial transformations of the content." c2pa.cropped "Areas of the asset's digital content were cropped out." c2pa.transcoded, c2pa.repackaged, c2pa.published: each "considered a non-editorial transformation". On c2pa.filtered: "a toolchain that automatically applies a filter to every photo it ingests declares c2pa.filtered each time, including for photos on which the filter has no perceptible effect."
- Ingredient (16.5.3): parentOf "The current asset is a derived asset or asset rendition of this ingredient." (14.10): "Validate that there are zero or one c2pa.ingredient assertions whose relationship is parentOf. If there is more than one, the manifest shall be rejected".
- Ingredient data (16.5.8): "it may be important to have ingredients where the data of the ingredient is provided - either embedded into the C2PA Manifest or via a URL that references the data. This is accomplished through the data field in the ingredient, which uses a hashed-uri to point to an embedded data assertion". Embedded data: "The Binary Data box of the embedded data assertion shall be the bits of a file (such as a raster image or text prompt) in whatever format is desired by the claim generator".
- Thumbnail (16.5.10): "it may be useful to also include a thumbnail of the ingredient to help establish the state of the ingredient at the time of import."

The data field is optional (CDDL: `? "data" : $hashed-uri-map / $hashed-ext-uri-map`). No sentence of 2.5 obliges a tool to embed the opened file. This is the boundary of the way: whether an earlier file is in the record is the choice of the tool that signed it.

### IPTC, Digital Source Type NewsCodes
https://cv.iptc.org/newscodes/digitalsourcetype/ (read as https://cv.iptc.org/newscodes/digitalsourcetype/?format=json&lang=en-GB, HTTP 200, 14,973 bytes, 20 concepts, dateReleased 2024-10-23). Definitions, en-GB:
- trainedAlgorithmicMedia: "Digital media created algorithmically using an Artificial Intelligence model trained on captured content"
- compositeWithTrainedAlgorithmicMedia: "Augmentation, correction or enhancement using a Generative AI model, such as with inpainting or outpainting operations"
- compositeSynthetic: "Mix or composite of several elements, at least one of which is Generative AI"
- digitalCapture: "The media was captured from a real-life source using a digital camera or digital recording device"
- computationalCapture: "The media is the result of capturing multiple frames from a real-life source using a digital camera or digital recording device, then automatically merging them into a single frame using digital signal processing techniques and/or non-generative AI. Includes High Dynamic Range (HDR) processing common in smartphone camera apps."
- algorithmicallyEnhanced: "Modification or correction by algorithm without changing the main content of the media, initiated or configured by a human, such as sharpening or applying noise reduction"
- algorithmicMedia: "Media created purely by an algorithm not based on any sampled training data, e.g. an image created by software using a mathematical formula"

### IETF (https://www.rfc-editor.org/rfc/rfcNNNN.txt, HTTP 200 each)
- RFC 9052, 4.4, what is signed: `Sig_structure = [ context : "Signature" / "Signature1", body_protected : empty_or_serialized_map, ? sign_protected : empty_or_serialized_map, external_aad : bstr, payload : bstr ]`. W5 builds ["Signature1", protected, h'', claim bytes] and verifies over its encoding. RFC 9053 gives the algorithm numbers (ES256 -7, ES384 -35, ES512 -36, PS256 -37, PS384 -38, PS512 -39, EdDSA -8).
- RFC 5280, 4.2: "A certificate-using system MUST reject the certificate if it encounters a critical extension it does not recognize or a critical extension that contains information that it cannot process."
- RFC 5280, 4.2.1.9: "The cA boolean indicates whether the certified public key may be used to verify certificate signatures. ... If the basic constraints extension is not present in a version 3 certificate, or the extension is present but the cA boolean is not asserted, then the certified public key MUST NOT be used to verify certificate signatures."
- RFC 5280, 4.2.1.3: "The keyCertSign bit is asserted when the subject public key is used for verifying signatures on public key certificates."
- RFC 8949: the CBOR reader accepts well-formed items only and rejects trailing bytes; C2PA 14.6: "If the content of the claim is not well-formed CBOR, the claim shall be rejected".

## Not readable today

- ISO 19566-5 (JUMBF), https://www.iso.org/standard/84635.html: HTTP 403, page text "Just a moment... Enable JavaScript and cookies to continue". Not retried, not routed around. The standard is sold by ISO. The box layout W5 reads (superbox, description box with UUID, label and toggles, content boxes, the `self#jumbf=` URI form) is taken from the C2PA specification's own text and figures, which restate what they use.
- Nothing else refused.

## Third-party data the way ships

- C2PA Trust List. Source https://github.com/c2pa-org/conformance-public/blob/main/trust-list/C2PA-TRUST-LIST.pem. Retrieved 2026-12-26; fetched again 2026-12-27 from raw.githubusercontent.com, HTTP 200, identical: 48,995 bytes, 38 certificates, SHA-256 95df1be27ad4a45f498855baadd2050de1e3e0aa04ed2a23fc3ff79c60fa4ca3. Licence of the repository: Creative Commons Attribution 4.0 International (LICENSE, 18,656 bytes). Shipped unchanged as app/src/ways/W5/trustlist.ts.
- Read with W5's own verifier on 2026-12-27: 38 of 38 are CA certificates, 38 of 38 inside their validity period; 23 are self-issued and 23 of 23 verify under their own key (18 ECDSA P-384, 1 ECDSA P-521, 4 RSA). 15 are issued by certificates not on the list; W5 treats a listed certificate as an anchor and does not look above it.
- It is a snapshot. A signer under an anchor added after 2026-12-26 is answered "not trusted" (fails closed). An anchor the C2PA removes after 2026-12-26 stays trusted by the app until the snapshot is replaced.
- No test key, test certificate or test anchor is in the shipped list (test: no certificate named "fishifry"; the test anchor enters only through `createWay({ anchors })`).

## What W5 checks, in order

1. Finds the manifest store: JPEG APP11 segments (contiguous, in sequence), PNG caBX chunk, WebP/RIFF C2PA chunk, TIFF/DNG tag 0xCD41 in the first or last directory, ISO-BMFF (HEIF/HEIC/AVIF, MP4, MOV) C2PA uuid box. More than one store: invalid, as 14.5.
2. Parses the JUMBF store and the active manifest (the last); an ambiguous label is unresolved.
3. Claim: well-formed CBOR, v1 or v2 claim, every listed assertion present and hashing (SHA-256/384/512) to the value the claim lists; an assertion in the store that the claim does not list is a failure.
4. Signature: COSE_Sign1 with tag 18, one credential, the algorithm among ES256/384/512, PS256/384/512, EdDSA (Ed25519); verified through WebCrypto over the Sig_structure.
5. Signing certificate: C2PA profile (v3, claim-signing EKU 1.3.6.1.4.1.62558.2.1, digitalSignature, not a CA, RSA at least 2048 bits, no unprocessed critical extension).
6. Chain: each certificate signed by the next, each issuer a CA allowed to sign certificates, path length kept, ending in a trust anchor; every certificate inside its validity period at the validation time.
7. Hard binding, exactly one: c2pa.hash.data (exclusions must lie inside the span where the store was found) or c2pa.hash.bmff.v2/v3 (exclusions limited to the C2PA uuid box, /mfra, /free, /skip) recomputed over the probed bytes.
8. Record structure: an actions assertion exists; c2pa.created or c2pa.opened is the first action of the first actions assertion and nowhere else; c2pa.opened names exactly one parentOf ingredient by a matching hashed reference; at most one parentOf.
9. The parent ingredient's own manifest, and its parent's, as far as the store holds them (up to 16), each through steps 3 to 6 and 8.
10. Ingredient `data`: resolved inside the store, hash matched, first bytes read by the core's `detect`; returned only when they are a picture or video.

## What W5 does not check, and so never claims

- Whether what the signer states is true. The proof is who stated it and that nothing changed since.
- Time-stamps (RFC 3161). Validity is judged at the validation time, which 14.8 prescribes when no usable time-stamp exists; a record whose credential has expired is answered NO_DETERMINISTIC_OUTCOME even if a valid time-stamp would keep it valid. Fails closed.
- Revocation online (no network call). A stapled OCSP status of "revoked" fails closed; the OCSP response's own signature is not validated; this path is not executed by a test.
- ML-DSA signatures (named, not verified: WebCrypto has none), compressed manifests, update manifests, BMFF original/update boxes, Merkle and fragmented BMFF hashes, c2pa.hash.boxes, c2pa.hash.collection.data, c2pa.hash.segment, multi-asset hashes, cloud data, remote and sidecar manifests, redacted ingredients' claim-signature method, deprecated data boxes. Each stops with NO_DETERMINISTIC_OUTCOME naming it.
- Name constraints, policy constraints, AKI/SKI matching, EKU on CA certificates. A critical extension W5 does not process fails closed.
- The histories of componentOf and inputTo ingredients: their presence alone blocks the "own original" answer.
- That the returned earlier file is itself free of any earlier filter or AI step. The answer is "the file that was opened before the recorded step"; the finding's evidence says whether that file had credentials of its own and what they record.
- The legacy encoding of 2022 writers (a hash inside an action parameter stored as an array of integers): rejected, since the CDDL of 2.5 says byte string.
- The thumbnail is never returned. A relabelled, estimated or generated original is never returned. No score.

## Decision per case (each row executed by a test on built vectors)

| Record | unfilter | un-AI |
|---|---|---|
| Valid; a filter step (c2pa.filtered, c2pa.color_adjustments, ...; or algorithmicallyEnhanced) after c2pa.opened; the parentOf ingredient's `data` is a picture or video | COMPLIANCE, that file returned byte for byte | as its own row says |
| Valid; a step with an AI source type (compositeWithTrainedAlgorithmicMedia, ...) after c2pa.opened; `data` is a picture or video | as its own row says | COMPLIANCE, that file returned byte for byte |
| Valid; c2pa.created with trainedAlgorithmicMedia, no ingredient | COMPLIANCE, own original (no filter listed, every action listed) | VIOLATION: no earlier media ever existed |
| Valid; c2pa.created with trainedAlgorithmicMedia, with listed inputs | by its actions | NO_DETERMINISTIC: the inputs are with whoever generated it |
| Valid; c2pa.created with digitalCapture, allActionsIncluded true, only neutral actions | COMPLIANCE, own original, no output | COMPLIANCE, own original, no output |
| Valid; computationalCapture, or allActionsIncluded false or omitted, or an action of unknown nature, or the earliest record opens a file with no history | NO_DETERMINISTIC (un-AI for computationalCapture; both for the others) | NO_DETERMINISTIC |
| Valid; the step is proven but the record carries only a thumbnail, or no ingredient data, or data that is not media | NO_DETERMINISTIC: the opened file is with whoever made the change | NO_DETERMINISTIC |
| Any failed step: bytes changed, assertion changed, signature broken, signer not under the Trust List, certificate expired or not yet valid or off-profile, COSE malformed, exclusion too wide, no or wrong hard binding, record structure wrong, two stores | NO_DETERMINISTIC | NO_DETERMINISTIC |
| No credentials; XMP Iptc4xmpExt:DigitalSourceType declared without a signature; a container W5 has no rule for (GIF, ...) | NO_DETERMINISTIC | NO_DETERMINISTIC |
| Not a picture or video | INVALID_INPUT, from the gate; W5 is not asked | same |

Containers executed: JPEG, PNG, WebP, TIFF, HEIF (ISO-BMFF picture), MP4 (c2pa.hash.bmff.v2 and v3), MOV. Signature algorithms executed end to end: EdDSA and ES256 on built vectors; PS256 on the C2PA's own sample files (claim signature step); ECDSA P-384, P-521 and RSA PKCS#1 certificate signatures on the Trust List's own certificates. Not executed: ES384, ES512, PS384, PS512 as claim signatures.

## Real files from the ruling body

Repository https://github.com/c2pa-org/public-testfiles ("A collection of test files with which to test C2PA implementations"), licence CC BY-SA 4.0 (LICENSE, 20,137 bytes, "Attribution-ShareAlike 4.0 International"), pushed 2026-12-19. The files were read under /tmp and are not in the home; only results are recorded. The 2.2 "good" directories are empty; files exist only under legacy/1.4, signed, per the repository, "using C2PA Tool's test certificate", which is not on the Trust List.

| File (legacy/1.4/image/jpeg/) | Bytes | SHA-256 (first 8, last 6) | W5 through the gate, shipped Trust List | Steps run one by one |
|---|---|---|---|---|
| adobe-20220124-C.jpg | 140,297 | 75a8da33…42d7f9 | NO_DETERMINISTIC: "the signing certificate lacks the C2PA claim-signing purpose (1.3.6.1.4.1.62558.2.1)" | PS256 verifies; data hash "matches all 89167 bytes outside 1 excluded range(s) of 51130 bytes"; chain verifies to its own test root |
| adobe-20220124-CA.jpg | 178,709 | cafc48c5…7651b3 | NO_DETERMINISTIC: "c2pa.opened does not name exactly one ingredient of this manifest by a matching hashed reference" (legacy integer-array hash) | PS256 verifies; data hash matches |
| adobe-20220124-E-sig-CA.jpg | 178,709 | 0d4c2774…cbbff2 | NO_DETERMINISTIC: "the PS256 signature does not verify over the claim" | signature fails, as the file is built to |
| adobe-20220124-E-dat-CA.jpg | 178,709 | dae9d121…42d7f9 | NO_DETERMINISTIC (stops at the same record-structure step as CA.jpg) | data hash "does not match the bytes of this file", as the file is built to |
| adobe-20220124-E-uri-CA.jpg | 178,709 | 56014faf…e4f3a6 | NO_DETERMINISTIC: "assertion c2pa.actions does not hash to the value the signed claim lists: it was changed after signing" | as the file is built to |
| adobe-20220124-A.jpg, -I.jpg | 61,720; 167,548 | f999fd78…dd0f23; 9d33d488…f1ae08 | NO_DETERMINISTIC: "The file carries no content credentials" | none to run |

Read from them: the real files carry the opened file as a thumbnail only (c2pa.thumbnail.ingredient.jpeg, 53,418 bytes, where the opened file A.jpg is 61,720 bytes) and no `data`. With a trusted signer W5 would answer these NO_DETERMINISTIC, "carries only a thumbnail".

## Outcome per door

The way succeeds for a door when one deterministic path to a settled state is proven by execution. Each path below is proven on vectors built and signed inside the tests; none is proven on a file signed under the real Trust List.

- P3 unfilter pictures: SUCCESS. Path: valid credentials whose record lists a filter step after c2pa.opened and embeds the opened file as the parentOf ingredient's `data`: that file returned byte for byte (JPEG, PNG, WebP, HEIF executed). Second path: a record from creation, every action listed, no filter: the file is its own original.
- P4 unfilter videos: SUCCESS. Same two paths on MP4 (BMFF hash v2 and v3); own-original also on MOV.
- P5 un-AI pictures: SUCCESS. Paths: the file opened before a step with a generative-AI source type, returned byte for byte; own original for a digitalCapture record with every action listed; VIOLATION for c2pa.created + trainedAlgorithmicMedia with no ingredient (JPEG, TIFF executed).
- P6 un-AI videos: SUCCESS. Same paths on MP4; VIOLATION executed on MP4.

Boundary, for every door: for a file outside those records the way terminates with NO_DETERMINISTIC_OUTCOME. What is missing and who holds it:
- No credentials, or credentials that fail a step: missing is a signed record for these exact bytes under the C2PA Trust List. Held by the camera or tool that made the file; nothing in the file can stand in for it.
- A proven step without the opened file in the record (the C2PA's own sample files are of this kind; `data` is optional in 16.5.8): missing is the opened file. Held by whoever made the change with the named tool.
- A record that does not state it lists every action, or names an action of unknown nature: missing is a complete record. Only the tools that made and changed the file can issue it.
How many files in circulation fall on the SUCCESS side was not measured and is not claimed.

## Not verified

- No real file signed under a Trust List anchor was obtainable from the C2PA's repositories; the trusted path is executed on built vectors only.
- WebCrypto in Android WebView and WKWebView: Ed25519, ECDSA P-256/384/521, RSA-PSS and RSASSA-PKCS1-v1_5 verification were executed on Node 24 only. Where an engine lacks an algorithm the verify call throws; W5 answers NO_DETERMINISTIC_OUTCOME for that file (fails closed). Not run on a device.
- ES384, ES512, PS384, PS512 claim signatures; the stapled OCSP path; AVIF and DNG as distinct vectors (they share the HEIF and TIFF readers that were executed).
- Size limits on a device: W5 holds the file and one copy of the store in memory; a multi-gigabyte video was not tried.

## Integration needs

- Registry: `export { way as W5 } from './W5/index.ts';` in app/src/ways/registry.ts (not edited by this tandem).
- Contract need, "now": the core contract names no source for the validation time. W5 takes it from `createWay({ now })`; the exported `way` reads the device clock once per probe. Every finding states the day used and its source. Consequence: the same bytes give the same answer for the same validation time; an answer changes from COMPLIANCE or VIOLATION to NO_DETERMINISTIC_OUTCOME on the day a certificate on the path expires. If the core wants the time to come from one place, pass it through `createWay`.
- UI wording: COMPLIANCE without `output` means "this file is its own original", nothing to save. COMPLIANCE with `output` means "the file that was opened before the recorded step, as the record carries it"; its `mime` comes from reading its first bytes, not from the record. VIOLATION (un-AI only) means "generated, no earlier media ever existed". The signer's name and tool are in the condition text; show them, since the proof is who stated it.
- W5 imports `detect` and `HEAD_LENGTH` from app/src/core/signature.ts.
- Bundle: `src/ways/W5/index.ts` alone, esbuild 0.28.2, minified: 110,958 bytes (46,548 gzip -9), of which the Trust List text is about 49 KB. testkit.ts is not reachable from index.ts ("testkit" occurs 0 times in the bundle).
- The Trust List snapshot ages: replacing trustlist.ts (source, date, byte count, SHA-256 in its header) is a maintenance step someone must own.
