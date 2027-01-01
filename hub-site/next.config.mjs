import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare';

// يفعّل bindings كلودفلير أثناء `next dev` محلياً فقط (لا يؤثر على البناء).
initOpenNextCloudflareForDev();

/** @type {import('next').NextConfig} */
const nextConfig = {
  // السماح بمعاينة localhost:3005 كما في مواصفات الجلسة
  reactStrictMode: true,
};

export default nextConfig;
