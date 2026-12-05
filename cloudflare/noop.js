// Cloudflare compresses responses by itself, so `compression` is not needed there.
module.exports = () => (req, res, next) => next();
