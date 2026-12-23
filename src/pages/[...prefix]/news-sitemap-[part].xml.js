// Only exists when more than 1,000 stories fall in the two-day window (spec 3.7).
import { languagePaths } from '../../lib/i18n.mjs';
import { newsParts, newsXml } from '../../lib/xml.mjs';
export const getStaticPaths = () =>
  languagePaths().flatMap(({ params, props }) => newsParts(props.code).slice(1).map((stories, i) => ({ params: { ...params, part: String(i + 2) }, props: { ...props, stories } })));
export const GET = ({ props }) => newsXml(props.code, props.stories);
