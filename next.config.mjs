/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true
  },
  transpilePackages: ['@supabase/supabase-js', '@supabase/ssr', 'lucide-react', 'recharts'],
};

export default nextConfig;
