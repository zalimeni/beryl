interface RecipePictureProps {
  /** A short-lived signed address, or nothing when the recipe has no picture. */
  src: string | undefined;
}

/**
 * The recipe's picture, in the details below the steps. It draws nothing when there
 * is no picture, so a recipe without one looks as it did. The picture is
 * decorative: the title already names the dish.
 */
export function RecipePicture({ src }: RecipePictureProps) {
  if (!src) return null;
  return (
    <figure className="recipe-picture">
      {/* A plain img: the address is signed and changes on every load, so
          next/image would add an image proxy and a cache that never hits. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" decoding="async" referrerPolicy="no-referrer" />
    </figure>
  );
}
