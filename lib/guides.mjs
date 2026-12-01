// 官方任务说明：几个资料来源抓不到任务步骤、但官方有公开教程的项目，照官方教程整理。
// 只放官方公开、任何人都看得到的资料，每笔都附来源和整理日期；官方页面有变动时工具会通知（watch）。
// 步骤格式跟其他来源一样：「标题: 说明」，写到 daily／weekly 的会被当成每天／每周任务。
export const GUIDES = [
  {
    name: 'Primus Labs',
    join: 'https://app.primuslabs.xyz',
    src: 'https://docs.primuslabs.xyz/primus-network/alphanet/tutorials',
    watch: 'https://docs.primuslabs.xyz/primus-network/alphanet/tutorials',
    at: '2026-12-01',
    cost: 'Low',
    diff: 'Easy',
    req: ['wallet', 'twitter'],
    own: true, /* 要用你本人的帐号做验证（zkTLS），别人或程式代做不算你的分 */
    steps: [
      'Connect wallet: open app.primuslabs.xyz and click "Connect Wallet" (a separate wallet is safer)',
      'Install the Primus extension: click "Enable Extension" and add it from the Chrome Web Store',
      'Verify X: follow @primus_labs and repost the campaign post, then click "Verify Now"; needs about 0.000035 Base ETH network fee (refunded if it fails) plus Base gas',
      'Verify other accounts: TikTok, GitHub, Luma, Spotify and any other cards on the page, each with "Verify Now" to earn more reputation',
      'Kaito campaign: connect X on the Primus Kaito page and submit up to 10 original posts about Primus',
      'Check for new tasks weekly: Primus adds new verification tasks from time to time',
    ],
  },
];
