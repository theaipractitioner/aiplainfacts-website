import { languagePaths } from '../../lib/i18n.mjs';
import { newsParts, newsXml } from '../../lib/xml.mjs';
export const getStaticPaths = languagePaths;
export const GET = ({ props }) => newsXml(props.code, newsParts(props.code)[0]);
