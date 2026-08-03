import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'GTM in a Box',
  description: 'Go-to-market guidance from the super{set} hive.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
