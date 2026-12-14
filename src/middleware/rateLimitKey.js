const { timingSafeEqual } = require("node:crypto");
const { isIP } = require("node:net");
const { ipKeyGenerator } = require("express-rate-limit");

module.exports = function rateLimitKey(req) {
    const expected = process.env.PROXY_SECRET;
    const supplied = req.get("X-Bookshelf-Proxy-Secret");
    const forwardedIp = req.get("X-Bookshelf-Client-IP");
    if (expected && supplied && forwardedIp && isIP(forwardedIp)) {
        const expectedBytes = Buffer.from(expected);
        const suppliedBytes = Buffer.from(supplied);
        if (expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes)) {
            return ipKeyGenerator(forwardedIp);
        }
    }
    return ipKeyGenerator(req.ip);
};
