const REFERER_RULE_ID = 1

export const MEDIA_REQUEST_DOMAINS = [
  'api.bilibili.com',
  'hdslb.com',
  'subtitle.bilibili.com',
  'bilivideo.com',
  'bilivideo.cn',
  'mountaintoys.cn',
  'akamaized.net',
  'fastly.net',
  'yirujs.com',
] as const

export async function configureDnr(): Promise<void> {
  const dnr = chrome.declarativeNetRequest
  if (!dnr?.updateDynamicRules) return

  const rule: chrome.declarativeNetRequest.Rule = {
    id: REFERER_RULE_ID,
    priority: 1,
    action: {
      type: 'modifyHeaders',
      requestHeaders: [
        {
          header: 'Referer',
          operation: 'set',
          value: 'https://www.bilibili.com/',
        },
      ],
    },
    condition: {
      requestDomains: [...MEDIA_REQUEST_DOMAINS],
      resourceTypes: ['xmlhttprequest', 'media', 'other'],
    },
  }

  await dnr.updateDynamicRules({
    removeRuleIds: [REFERER_RULE_ID],
    addRules: [rule],
  })
}
