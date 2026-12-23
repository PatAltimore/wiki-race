/** A Wikipedia article with a usable lead image. */
export interface Candidate {
  pageId: number;
  title: string;
  /** Short Wikidata description, e.g. "Species of mammal". May be empty. */
  description: string;
  /** Thumbnail URL on upload.wikimedia.org (about 400px wide). */
  thumbUrl: string;
  width: number;
  height: number;
  /** Commons file name without the "File:" prefix, e.g. "Giraffe_Mikumi.jpg". */
  fileName: string;
}

/** Raw page object from the Action API (formatversion=2). Only fields we use. */
export interface ApiPage {
  pageid: number;
  title: string;
  missing?: boolean;
  description?: string;
  pageimage?: string;
  thumbnail?: { source: string; width: number; height: number };
  pageprops?: { disambiguation?: string };
}

export interface ApiResponse {
  query?: { pages?: ApiPage[] };
  continue?: Record<string, string>;
}
