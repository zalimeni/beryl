// Names for recipe pictures. Pure, so client code may import it.
//
// A picture lives in the private Storage bucket `recipe-images`. The recipe
// row keeps the path of the page-size file, `<recipe id>/<hash>.webp`. The
// list thumbnail sits beside it as `<recipe id>/<hash>-thumb.webp`. The hash
// is the SHA-256 of the page-size file, so a name never changes meaning.

export const IMAGE_BUCKET = 'recipe-images';

/**
 * The hidden form field that carries the address of a picture found on the
 * page from the import review to the save. The address is text for the
 * server to fetch through the guarded fetch. The browser never loads it.
 */
export const IMAGE_SOURCE_FIELD = 'image_source_url';

/** The form field that carries a picture file sent from the phone. */
export const PICTURE_FILE_FIELD = 'picture';

/** The most bytes of a picture a person may upload from the device. */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

export interface ImagePaths {
  main: string;
  thumb: string;
}

/** The paths for a picture with this content hash. */
export function imagePaths(recipeId: string, hash: string): ImagePaths {
  return { main: `${recipeId}/${hash}.webp`, thumb: `${recipeId}/${hash}-thumb.webp` };
}

/** The thumbnail beside a page-size path, or null when the path is not one of ours. */
export function thumbPathOf(mainPath: string): string | null {
  return mainPath.endsWith('.webp') ? mainPath.replace(/\.webp$/, '-thumb.webp') : null;
}
