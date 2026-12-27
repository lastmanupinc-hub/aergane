// The export layouts W6 knows by their file naming.
//
// `record.stated` is the hinge of this way. It is true only when the platform itself documents which file of a
// pair is the earlier one, or the export's own index states it. Where it is false the naming is evidence, not
// proof, and the way answers NO_DETERMINISTIC_OUTCOME. Sources and dates: facts F-W6 (tandem/W6/facts.md).

export type LayoutId = 'google-takeout' | 'apple-device' | 'snapchat-memories';

/** The part the naming gives a file: made from another file, the file before that, or a layer laid over media. */
export type Role = 'later' | 'earlier' | 'layer';

export type MediaKind = 'picture' | 'video';

export interface Layout {
  id: LayoutId;
  /** 'edit-pair': an edited copy beside the file it was made from. 'layer-pair': media beside a layer laid over it. */
  shape: 'edit-pair' | 'layer-pair';
  /** The export, in words, with its article. */
  export: string;
  /** Who defines the export and holds the missing statement. */
  agency: string;
  /** The naming, in words. */
  pattern: string;
  record: {
    /** True only when the agency documents the pairing or the export's own index states it. */
    stated: boolean;
    /** Where the naming is known from, and what the agency's own pages say, with the date read. */
    basis: string;
  };
  /** The agency's own documented way to the earlier file; empty when the pages read give none. */
  route: string;
}

export const LAYOUTS: Readonly<Record<LayoutId, Layout>> = {
  'google-takeout': {
    id: 'google-takeout',
    shape: 'edit-pair',
    export: 'a Google Photos export from Google Takeout',
    agency: 'Google',
    pattern: '"<name>-edited.<ext>" beside "<name>.<ext>" and "<name>.<ext>.supplemental-metadata.json"',
    record: {
      stated: false,
      basis:
        'third-party tools and Google Photos community threads. Google\'s own Takeout help (read 2026-12-26) says only ' +
        'that "Any additional metadata that isn\'t from the original file, like comments within Google Photos, are ' +
        'downloaded to a secondary JSON file"; it does not mention edited copies or their names',
    },
    route:
      'in Google Photos, "To undo changes to an edited photo, tap Edit … Revert." (Google Photos Help, read 2026-12-26). ' +
      'That works for edits saved in place, not for a photo saved as a copy.',
  },
  'apple-device': {
    id: 'apple-device',
    shape: 'edit-pair',
    export: 'an iPhone or iPad photo import (DCIM folder)',
    agency: 'Apple',
    pattern: '"IMG_E<number>.<ext>" beside "IMG_<number>.<ext>" and "IMG_<number>.AAE"',
    record: {
      stated: false,
      basis:
        'Apple Community threads. No Apple Support page read on 2026-12-26 documents the "IMG_E" name or the AAE file',
    },
    route:
      'on iCloud.com choose More Download Options, then Unmodified Originals: "Photos and videos are downloaded in the ' +
      'same file format that was originally captured or imported and do not include any edits." (iCloud User Guide, ' +
      'read 2026-12-26). In Photos on iPhone or Mac: "Export Unmodified Original".',
  },
  'snapchat-memories': {
    id: 'snapchat-memories',
    shape: 'layer-pair',
    export: 'a Snapchat Memories export (My Data)',
    agency: 'Snap',
    pattern: '"<id>-main.<ext>" beside "<id>-overlay.png"',
    record: {
      stated: false,
      basis:
        'third-party export tools. Snap\'s own help page on My Data (read 2026-12-26) names the zip file, index.html ' +
        'and the Memories page, and says nothing of main or overlay files',
    },
    route: '',
  },
};
