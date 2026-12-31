// Runtime configuration for the separated SAVX Store frontend.
// Set `API_ORIGIN` to your deployed backend URL (e.g. "https://api.yourdomain.com")
// when hosting frontend and backend on different domains.
(function () {
    var existing = window.SAVX_CONFIG || {};
    var metaApiOrigin = document
        .querySelector('meta[name="savx-api-origin"]')
        ?.getAttribute('content')
        ?.trim();

    var isLocalHost =
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1';

    var defaultLocalOrigin =
        isLocalHost && window.location.port !== '3000'
            ? 'http://localhost:3000'
            : '';

    var productionOrigin = isLocalHost ? '' : 'https://wear-production.up.railway.app';
    var apiOrigin = (existing.API_ORIGIN || metaApiOrigin || defaultLocalOrigin || productionOrigin).replace(/\/+$/, '');
    var assetOrigin = (existing.ASSET_ORIGIN || apiOrigin || '').replace(/\/+$/, '');

    window.SAVX_CONFIG = {
        API_ORIGIN: apiOrigin,
        ASSET_ORIGIN: assetOrigin
    };
})();
