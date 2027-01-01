// The two copies of each story image, made from the site source file (spec v0.12, I7). Withdrawn stories have none.
import { allEnabledStories } from '../../../lib/stories.mjs';
import { storyImage, makeCopy } from '../../../lib/images.mjs';
export const getStaticPaths = () =>
  allEnabledStories().flatMap((s) => {
    const image = storyImage(s.code, s);
    return (image?.copies ?? []).map(({ name, width, height }) => ({ params: { lang: s.code, name }, props: { file: image.file, width, height } }));
  });
export const GET = async ({ props }) => new Response(await makeCopy(props.file, props), { headers: { 'Content-Type': 'image/webp' } });
