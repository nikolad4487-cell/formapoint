export default function indexNowKey(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.INDEXNOW_KEY;
  if (req.method !== 'GET' || !key || !/^[a-f0-9]{32}$/.test(key) || req.query?.key !== key) {
    res.statusCode = 404;
    res.end();
    return;
  }
  if (!['www.formapoint.online', 'formapoint.online'].includes(req.headers.host?.split(':')[0])) {
    res.statusCode = 404;
    res.end();
    return;
  }
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end(key);
}
