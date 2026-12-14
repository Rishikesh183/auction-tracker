import AuctionLive from '@/components/auction/AuctionLive';

// Static page (prerendered once at build): no server work per request and no ISR.
// Live data comes from Firebase RTDB in the browser.
export const dynamic = 'force-static';

export default function Auction2027Page() {
    return <AuctionLive />;
}
