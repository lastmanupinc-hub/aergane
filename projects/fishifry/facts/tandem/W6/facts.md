# W6 facts: what a person's own data export holds (researched with each platform's own pages, 2026-12-26)

Proof standard (F-0005): the earlier file is returned only when the platform itself documents which file of a pair is the earlier one, or the export's own index states it. A naming habit reported by third parties is evidence, not proof.

## Apple
- iCloud.com, More Download Options, "Unmodified Originals": "Photos and videos are downloaded in the same file format that was originally captured or imported and do not include any edits." The default download gives "the most compatible format for the device you are currently using". (iCloud User Guide, "Upload and download photos using iCloud.com", https://support.apple.com/en-my/guide/icloud-web-only/mmb5dbaf376f/icloud, read 2026-12-26)
- "Unmodified Originals (format as captured or imported)"; on iPhone: "then tap Export Unmodified Originals." (https://support.apple.com/en-us/111762, read 2026-12-26)
- Photos on Mac, "Export Unmodified Original": "You can export photos in the original file format in which they were imported into your photo library." Optional "sidecar XMP file" for IPTC. The page does not use the word edits. (https://support.apple.com/guide/photos/export-photos-videos-and-slideshows-pht6e157c5f/mac, read 2026-12-26)
- iCloud.com gives "the most recent version of photos and videos". (https://support.apple.com/en-us/108306, read 2026-12-26)
- privacy.apple.com copy: "Photos, videos, and documents are provided in their original formats." Nothing on edits or on how files are named. (https://support.apple.com/en-us/102208, read 2026-12-26)
- So Apple documents a route to the pre-edit file. The downloaded file carries no record of the route it came by, so a file in hand cannot be proved to be an Unmodified Original.
- Device import (DCIM): "IMG_E1234.JPG" beside "IMG_1234.JPG" and "IMG_1234.AAE" is described only in Apple Community threads (discussions.apple.com), which are users' reports. No Apple Support page found documents the "IMG_E" name or the AAE file. Not proof.

## Google Photos (Takeout)
- "Any additional metadata that isn't from the original file, like comments within Google Photos, are downloaded to a secondary JSON file." "The photo or video metadata still has the original timestamp preserved in the metadata embedded within the files." "Within your archive will be a file named archive_browser.html that will have additional information about the file formats". (https://support.google.com/accounts/answer/3024190 and https://support.google.com/photos/answer/3024190, read 2026-12-26)
- Neither page mentions edited copies or an "-edited" name. "Download photos or videos to your device" (https://support.google.com/photos/answer/7652919, read 2026-12-26) does not either.
- "<name>-edited.<ext>" beside "<name>.<ext>", one JSON per original and none for the edited copy, is reported by Google Photos Community threads and third-party tools only. The same sources report that the suffix can be cut short by a name-length limit, is in the account's language, and that an "-edited" file can exist with no original. Not proof, and not reliable enough to become proof by itself.
- Route Google documents inside the app: "To undo changes to an edited photo, tap Edit … Revert." "Save as copy: Makes a new photo with your edits without changes to the original." "You can't undo or adjust changes to photos you save as a copy." (https://support.google.com/photos/answer/6128850, read 2026-12-26). That is a stored-original route (way W1's ground), not an export.

## Snapchat (My Data, Memories)
- "Your 'My Data' download will arrive in the form of a zip file." "Double click on index.html". "Click 'Memories' in navigation bar on the left". "On this page, you'll be able to download your individual Memories, or all of them at once". To include them: "toggle 'Export your Memories' to on." (https://help.snapchat.com/hc/en-us/articles/7012305371156-How-do-I-download-my-data-from-Snapchat, read 2026-12-26)
- The page says nothing about file types, names, captions, stickers, filters or overlays. Nor does "How do I download a Snap from Memories?" (article 7047492542484) or the newsroom post on storage plans (https://newsroom.snap.com/snap-memory-storage), both read 2026-12-26.
- "<id>-main.<ext>" beside "<id>-overlay.png" (captions, stickers and drawings as a separate transparent picture) is reported by third-party export tools only. Not proof. Even taken as true it would cover the caption layer only: nothing reported or documented says a lens or colour filter is kept apart.
- The Snap as the person saw it (media and layer together) is not a file in the export, so there is no file in it that the "main" file could be returned for.

## Instagram and Facebook (Meta)
- Facebook: "Available information includes content and info you've shared, your activity and info we collect." HTML: "The ZIP file will contain folders with files, including any images and videos you've requested." JSON: "A machine readable format of your information". Media quality can be chosen. Nothing says the media is the original or kept apart from what was posted. (https://www.facebook.com/help/212802592074644, read 2026-12-26)
- Instagram's page (https://help.instagram.com/181231772500920) returned only its heading to an automated read: unread.
- No pair is documented. The export holds what was shared.

## TikTok
- The help page redirects to a page that returned only its title to an automated read (https://www.tiktok.com/support/faq_detail?id=7543597460594285112): unread. No pair is documented in anything read.

## BeReal
- The help page "Share & Download Memories" answered HTTP 403 to an automated read (recorded in the guard ledger, R012): unread. The search listing of BeReal's own help centre says a Memory can be saved one at a time and that all Memories cannot be downloaded at once. No pair is documented.

## Samsung Gallery
- "It is easy to revert the edited photos back to original." "Tap on Revert." "Tap on Revert to original." "Note: This feature is available in selected models/software version only." Nothing on where the original is kept or on files copied off the phone. (https://www.samsung.com/in/support/mobile-devices/how-to-get-original-version-of-edited-image-on-samsung-devices/, read 2026-12-26). A stored-original route (W1's ground), not an export.

## What follows for W6
- No platform read documents which file of an export pair is the earlier one, and no export index is documented as stating it. The hinge is one field per layout: `record.stated` in `app/src/ways/W6/layouts.ts`. All three are false.
- What would clear it, and who holds it: Google's statement of the "-edited" naming (help page or archive_browser.html); Apple's statement of the "IMG_E"/AAE naming; Snap's statement of what "main" and "overlay" hold. An actual export of the person's own, read on the device, could also show whether its index states the pairing; none was read here.
- The exports name no AI step, so W6 says the same for un-AI as for unfilter.

## Integration needs
- The picker has to hand over the files chosen together: a folder pick (`<input type="file" webkitdirectory multiple>`) or a multi-file pick. For each media file: `withExportSet(fromBlob(file.name, file), exportSetFor(file, allPickedFiles))`, both from `src/ways/W6/index.ts`. The set rides on the MediaInput as an extra own property `exportSet`; the gate's copy keeps it; core types are unchanged. Without it W6 returns no finding.
- Exports arrive as zip files. W6 takes entries by path and ranged read, so an unzip step on the device (not built) can feed it the same way.
- Registry line: `export { way as W6 } from './W6/index.ts';`
- No new dependency. No native code.
