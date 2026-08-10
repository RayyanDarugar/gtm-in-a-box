import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        // Company context used to be a third Contribute tab. It moved to
        // /team, next to the company profile, because it is the founder's own
        // company's material and is only ever read back by their own
        // workspace — /contribute is where work is offered to every other
        // team in the portfolio. Kept as a redirect rather than dropped:
        // links to the old tab exist in bookmarks and in past chat replies.
        source: '/contribute/context',
        destination: '/team',
        permanent: false,
      },
    ]
  },
}

export default nextConfig
