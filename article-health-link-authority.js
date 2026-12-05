// Build inputs are supplied by build.mjs; this module never reads files or calls a network.
const sortedPaths = (paths) => Object.freeze([...new Set(paths)].sort());
const publicPath = (path, suffixPattern) => `/${path.replace(suffixPattern, "")}`;

export const createArticleHealthLinkAuthority = ({ sourceFiles = [], navigableSourceFiles = [], coveredNamespaces = [], assetPaths = [], rewrites = [], redirects = [], serverFunctions = [] } = {}) => {
  const configuredRoutes = [
    ...rewrites.map(({ source }) => source),
    ...redirects.map(({ source }) => source),
    ...serverFunctions.map((path) => publicPath(path, /\.js$/u)),
  ];
  return Object.freeze({
    kind: "in_repo",
    version: "article-health-link-authority.v3",
    routes: sortedPaths([
      ...sourceFiles.map((path) => publicPath(path, /\.html$/u)),
      ...configuredRoutes,
    ]),
    navigable_routes: sortedPaths([
      ...navigableSourceFiles.map((path) => publicPath(path, /\.html$/u)),
      ...configuredRoutes,
    ]),
    covered_namespaces: sortedPaths(coveredNamespaces),
    asset_paths: sortedPaths(assetPaths.map((path) => `/${path}`)),
  });
};
// The build replaces this constant with the authority derived from its actual inputs.
export const ARTICLE_HEALTH_LINK_AUTHORITY = typeof __ARTICLE_HEALTH_LINK_AUTHORITY__ === "undefined"
  ? Object.freeze({ kind: "none" }) : __ARTICLE_HEALTH_LINK_AUTHORITY__;
