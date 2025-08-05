// Enhanced YouTube Channel Filter - Combining best features from both projects
console.log('[Enhanced Filter] Loading YouTube Channel Filter...');

// Configuration and state
let allowedChannels = [];
let useSubscriptions = true;
let subscribedChannels = new Set();
let processedElements = new WeakSet();
let observer = null;
let isInitialized = false;

// Page detection functions
function isHomePage() {
  return window.location.pathname === '/' || window.location.pathname === '/feed/subscriptions';
}

function isSearchPage() {
  return window.location.pathname === '/results' || window.location.pathname === '/search';
}

function isShortsPage() {
  return window.location.pathname.includes('/shorts');
}

function isShort(element) {
  // Check element type/class
  if (element.tagName.toLowerCase().includes('short') || 
      element.hasAttribute('is-short') ||
      element.matches('ytd-reel-video-renderer, ytd-reel-item-renderer, ytd-shorts-lockup-view-model-renderer') ||
      element.className.includes('short')) {
    return true;
  }
  
  // Check for shorts URLs in links
  const links = element.querySelectorAll('a[href]');
  for (const link of links) {
    if (link.href.includes('/shorts/')) {
      return true;
    }
  }
  
  // Check for shorts indicators in the element
  return element.querySelector('[href*="/shorts/"]') !== null ||
         element.querySelector('.shorts') !== null ||
         element.querySelector('[class*="short"]') !== null;
}

// CSS injection for better performance (from youtube-filter-extension)
function injectAdBlockingCSS() {
  const adBlockingRules = `
    /* Direct ad element hiding */
    ytd-display-ad-renderer,
    ytd-in-feed-ad-layout-renderer,
    ytd-ad-slot-renderer,
    ytd-promoted-video-renderer,
    ytd-compact-promoted-video-renderer,
    ytd-rich-item-renderer[is-promoted="true"],
    ytd-video-renderer[is-ad="true"],
    ytd-rich-grid-media[is-promoted="true"],
    ytd-banner-promo-renderer,
    ytd-statement-banner-renderer,
    ytd-video-masthead-ad-v3-renderer,
    ytd-merch-shelf-renderer,
    ytd-brand-video-singleton-renderer,
    ytd-shopping-unit-renderer,
    ytd-product-renderer,
    .ytd-promoted-sparkles-web-renderer,
    .ytd-premium-upsell-renderer,
    .ytd-membership-upsell-renderer,
    [data-promoted],
    [data-ad],
    #masthead-ad,
    #player-ads,
    #offer-module,
    .ytd-promoted-video-renderer,
    .ytd-display-ad-renderer,
    .ytd-ad-slot-renderer {
      display: none !important;
      visibility: hidden !important;
      height: 0 !important;
      width: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
    }
    
    /* Hide promoted containers */
    ytd-rich-item-renderer:has([class*="promoted"]),
    ytd-video-renderer:has([class*="promoted"]) {
      display: none !important;
    }
  `;

  const style = document.createElement('style');
  style.id = 'enhanced-youtube-filter-css';
  style.textContent = adBlockingRules;
  
  if (document.head) {
    document.head.appendChild(style);
  } else {
    // If head is not ready, wait
    const headObserver = new MutationObserver(() => {
      if (document.head) {
        document.head.appendChild(style);
        headObserver.disconnect();
      }
    });
    headObserver.observe(document, { childList: true, subtree: true });
  }
  
  console.log('[Enhanced Filter] CSS ad blocking rules injected');
}

// Smart subscription detection with multiple methods
async function detectSubscriptions() {
  if (!useSubscriptions) {
    console.log('[Enhanced Filter] Subscription detection disabled by user');
    return 0;
  }
  
  console.log('[Enhanced Filter] Detecting subscriptions...');
  let foundCount = 0;
  
  // Method 1: Load from stored subscription list (most reliable)
  try {
    const storedSubs = await new Promise(resolve => {
      if (!chrome.runtime?.id) {
        resolve({ subscribedChannelsList: [] });
        return;
      }
      chrome.storage.sync.get(['subscribedChannelsList'], resolve);
    });
    
    if (storedSubs.subscribedChannelsList && storedSubs.subscribedChannelsList.length > 0) {
      console.log(`[Enhanced Filter] 📋 Loading ${storedSubs.subscribedChannelsList.length} channels from stored list`);
      storedSubs.subscribedChannelsList.forEach(channelName => {
        subscribedChannels.add(channelName);
        foundCount++;
        console.log('[Enhanced Filter] ✅ Loaded stored subscription:', channelName);
      });
    }
  } catch (error) {
    console.log('[Enhanced Filter] Could not load stored subscriptions:', error.message);
  }
  
  // Method 2: Detect from sidebar "Subscriptions" section
  console.log('[Enhanced Filter] 🔍 Looking for sidebar subscriptions...');
  
  // Find the "Subscriptions" section in sidebar
  const sidebarSections = document.querySelectorAll('ytd-guide-section-renderer');
  let subscriptionsSection = null;
  
  sidebarSections.forEach(section => {
    const sectionTitle = section.querySelector('#header yt-formatted-string, #header #title');
    if (sectionTitle && sectionTitle.textContent.trim().toLowerCase() === 'subscriptions') {
      subscriptionsSection = section;
      console.log('[Enhanced Filter] 🎯 Found "Subscriptions" section in sidebar');
    }
  });
  
  if (subscriptionsSection) {
    const subscriptionLinks = subscriptionsSection.querySelectorAll('ytd-guide-entry-renderer a[href*="/@"], ytd-guide-entry-renderer a[href*="/channel/"]');
    console.log(`[Enhanced Filter] 🔍 Found ${subscriptionLinks.length} subscription links in sidebar`);
    
    subscriptionLinks.forEach(link => {
      const channelName = link.textContent.trim();
      const channelUrl = link.href;
      
      if (channelName && channelName.length > 2 && !subscribedChannels.has(channelName)) {
        subscribedChannels.add(channelName);
        foundCount++;
        console.log('[Enhanced Filter] ✅ Found subscribed channel from sidebar:', channelName);
        
        const channelId = extractChannelId(channelUrl);
        if (channelId) subscribedChannels.add(channelId);
      }
    });
  } else {
    console.log('[Enhanced Filter] ❌ Could not find "Subscriptions" section in sidebar');
  }
  
  // Method 3: If on subscriptions page, collect and store all subscriptions
  if (window.location.pathname === '/feed/subscriptions') {
    console.log('[Enhanced Filter] 🎯 On subscriptions page - collecting all subscriptions for storage');
    const newSubscriptions = new Set();
    
    const subChannels = document.querySelectorAll('ytd-video-renderer #channel-name a, ytd-rich-item-renderer #channel-name a');
    console.log(`[Enhanced Filter] 🔍 Found ${subChannels.length} channel links on subscriptions page`);
    
    subChannels.forEach(element => {
      const channelName = element.textContent.trim();
      const channelUrl = element.href;
      
      if (channelName && channelName.length > 2) {
        subscribedChannels.add(channelName);
        newSubscriptions.add(channelName);
        foundCount++;
        console.log('[Enhanced Filter] ✅ Found subscribed channel from subscriptions page:', channelName);
        
        if (channelUrl) {
          const channelId = extractChannelId(channelUrl);
          if (channelId) subscribedChannels.add(channelId);
        }
      }
    });
    
    // Store the discovered subscriptions for future use
    if (newSubscriptions.size > 0) {
      try {
        const subscriptionsList = Array.from(newSubscriptions);
        await new Promise((resolve, reject) => {
          if (!chrome.runtime?.id) {
            reject(new Error('Extension context invalidated'));
            return;
          }
          chrome.storage.sync.set({ 
            subscribedChannelsList: subscriptionsList,
            lastSubscriptionUpdate: Date.now()
          }, () => {
            if (chrome.runtime.lastError) {
              reject(chrome.runtime.lastError);
            } else {
              resolve();
            }
          });
        });
        console.log(`[Enhanced Filter] 💾 Stored ${subscriptionsList.length} subscriptions for future use`);
      } catch (error) {
        console.log('[Enhanced Filter] Could not store subscriptions:', error.message);
      }
    }
  }
  
  console.log(`[Enhanced Filter] Total subscribed channels detected: ${subscribedChannels.size}`);
  
  // If no subscriptions detected, provide detailed debug info
  if (subscribedChannels.size === 0) {
    console.log('[Enhanced Filter] ⚠️ No subscriptions detected! Detailed debugging...');
    
    // Show all possible sidebar structures
    const sidebarStructures = [
      'ytd-guide-renderer',
      'ytd-guide-subscriptions-section-renderer', 
      '#guide-subscriptions-section',
      'ytd-guide-entry-renderer'
    ];
    
    sidebarStructures.forEach(selector => {
      const elements = document.querySelectorAll(selector);
      console.log(`[Enhanced Filter] 🔍 "${selector}": found ${elements.length} elements`);
    });
    
    // Show all links in sidebar for manual inspection
    const allSidebarLinks = document.querySelectorAll('ytd-guide-renderer a, #guide a');
    console.log(`[Enhanced Filter] 🔍 All sidebar links: found ${allSidebarLinks.length} total links`);
    
    allSidebarLinks.forEach((link, index) => {
      if (index < 15) { // Show first 15 for debugging
        console.log(`[Enhanced Filter] 🔍 Sidebar link ${index + 1}:`, {
          text: link.textContent.trim(),
          href: link.href,
          hasChannelUrl: link.href && (link.href.includes('/@') || link.href.includes('/channel/'))
        });
      }
    });
    
    console.log('[Enhanced Filter] 💡 Use the extension popup to manually add channels you want to see.');
    console.log('[Enhanced Filter] 🔧 Or navigate to youtube.com/feed/subscriptions to help detection.');
  }
  
  return foundCount;
}

// Extract channel ID from URL (from youtube-filter-extension)
function extractChannelId(url) {
  try {
    const urlObj = new URL(url);
    if (!urlObj.hostname.includes('youtube.com')) return null;
    
    const pathParts = urlObj.pathname.split('/');
    
    // Handle different URL formats
    if (pathParts.includes('channel')) {
      const channelIndex = pathParts.indexOf('channel');
      return pathParts[channelIndex + 1];
    } else if (pathParts.includes('c')) {
      const channelIndex = pathParts.indexOf('c');
      return pathParts[channelIndex + 1];
    } else if (pathParts.includes('user')) {
      const userIndex = pathParts.indexOf('user');
      return pathParts[userIndex + 1];
    } else if (pathParts[1] && pathParts[1].startsWith('@')) {
      return pathParts[1];
    }
    
    return pathParts[pathParts.length - 1];
  } catch (error) {
    console.error('[Enhanced Filter] Error extracting channel ID:', error);
    return null;
  }
}

// Enhanced sponsored content detection
function isSponsored(element) {
  // Direct ad indicators
  const adSelectors = [
    'ytd-promoted-video-renderer',
    'ytd-display-ad-renderer',
    'ytd-ad-slot-renderer',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-brand-video-singleton-renderer'
  ];

  // Check if element directly matches ad selectors
  if (adSelectors.some(selector => element.matches(selector))) {
    return true;
  }

  // Check for promoted attributes
  if (element.hasAttribute('is-promoted') || 
      element.hasAttribute('is-ad') ||
      element.hasAttribute('data-promoted') ||
      element.hasAttribute('data-ad')) {
    return true;
  }

  // Check for sponsored text in specific elements
  const textElement = element.querySelector('#sponsor-button, .ytd-video-meta-block, .ytd-promoted-sparkles-text-search-renderer');
  if (textElement) {
    const text = textElement.textContent.toLowerCase();
    if (text.includes('sponsored') || text.includes('ad') || text.includes('promoted')) {
      return true;
    }
  }

  return false;
}

// Enhanced element processing
function processElement(element) {
  if (processedElements.has(element)) return;
  processedElements.add(element);

  // Skip non-video elements
  if (!element.tagName || !element.tagName.toLowerCase().includes('ytd-')) {
    return;
  }

  // Check for sponsored content first - always hide these
  if (isSponsored(element)) {
    element.style.display = 'none';
    console.log('[Enhanced Filter] 🚫 Removed sponsored content');
    return;
  }

  // Extract channel information with enhanced selectors for playlists and shorts
  const channelElement = element.querySelector(`
    #channel-name a,
    #text > a,
    .ytd-channel-name a,
    #channel-info a,
    #byline-container a,
    [href*='channel'] a,
    [href*='user'] a,
    [href*='@'] a,
    yt-formatted-string.ytd-channel-name,
    #owner-text a,
    #author-text,
    ytd-playlist-byline-renderer a,
    ytd-playlist-byline-renderer yt-formatted-string,
    .ytd-playlist-byline-renderer a,
    ytd-reel-item-renderer a[href*="/@"],
    ytd-reel-item-renderer a[href*="/channel/"],
    .reel-item-endpoint a
  `);

  if (!channelElement) {
    // If we can't find channel information and we're on search page, hide it
    if (isSearchPage()) {
      element.style.display = 'none';
      console.log('[Enhanced Filter] ❌ SEARCH BLOCKED (no channel info):', element.tagName);
    }
    return;
  }

  const channelName = channelElement.textContent.trim();
  const channelUrl = channelElement.href;
  const channelId = channelUrl ? extractChannelId(channelUrl) : null;
  
  // Check various allowlists
  const hasVerifiedBadge = element.querySelector('.ytd-channel-name .badge-style-type-verified-artist, .badge-style-type-verified, .ytd-channel-name .badge') !== null;
  const isSubscribedChannel = useSubscriptions && (subscribedChannels.has(channelName) || (channelId && subscribedChannels.has(channelId)));
  const isAllowedChannel = allowedChannels.includes(channelName) || (channelId && allowedChannels.includes(channelId));
  
  // A channel is allowed if it meets any of these criteria
  const isAllowedContent = hasVerifiedBadge || isSubscribedChannel || isAllowedChannel;

  // Apply filtering rules based on page type
  const isShortVideo = isShort(element);
  const isPlaylist = element.matches('ytd-playlist-renderer');
  let shouldShow = false;
  
  if (isSearchPage()) {
    // Search results: STRICTLY only subscribed OR manually allowed channels (NO EXCEPTIONS)
    shouldShow = isSubscribedChannel || isAllowedChannel;
    
    // Extra strict filtering for search results
    if (!shouldShow && channelName) {
      console.log('[Enhanced Filter] ❌ SEARCH BLOCKED (not subscribed/allowed):', channelName, `(${isPlaylist ? 'playlist' : isShortVideo ? 'short' : 'video'})`);
    }
  } else if (isHomePage()) {
    // Home page: regular videos from subscribed/verified, shorts from allowed
    if (isShortVideo) {
      shouldShow = isAllowedContent;
    } else {
      shouldShow = isSubscribedChannel || hasVerifiedBadge;
    }
  } else if (isShortsPage()) {
    // Shorts page: show allowed content
    shouldShow = isAllowedContent;
  } else {
    // Other pages: hide unallowed shorts, show everything else
    shouldShow = !isShortVideo || isAllowedContent;
  }
  
  // Apply visibility
  element.style.display = shouldShow ? 'block' : 'none';
  
  // Enhanced logging for debugging
  const contentType = isPlaylist ? 'playlist' : isShortVideo ? 'short' : 'video';
  const pageType = isSearchPage() ? 'SEARCH' : isHomePage() ? 'HOME' : isShortsPage() ? 'SHORTS' : 'OTHER';
  
  if (!shouldShow) {
    console.log(`[Enhanced Filter] ❌ HIDDEN [${pageType}]:`, channelName, `(${contentType})`, {
      isSubscribed: isSubscribedChannel,
      isAllowed: isAllowedChannel,
      hasVerifiedBadge,
      element: element.tagName
    });
  } else {
    console.log(`[Enhanced Filter] ✅ ALLOWED [${pageType}]:`, channelName, `(${contentType})`, {
      isSubscribed: isSubscribedChannel,
      isAllowed: isAllowedChannel,
      hasVerifiedBadge
    });
  }
}

// Main filtering function
async function filterContent() {
  console.log('[Enhanced Filter] Starting content filtering...');
  
  // Load settings from storage with error handling
  let result;
  try {
    result = await new Promise((resolve, reject) => {
      if (!chrome.runtime?.id) {
        reject(new Error('Extension context invalidated'));
        return;
      }
      chrome.storage.sync.get(['allowedChannels', 'useSubscriptions'], resolve);
    });
  } catch (error) {
    console.log('[Enhanced Filter] Storage access failed (extension reloaded):', error.message);
    return; // Exit gracefully if extension context is invalid
  }
  
  allowedChannels = result.allowedChannels || [];
  useSubscriptions = result.useSubscriptions !== false; // Default to true
  
  console.log('[Enhanced Filter] Settings loaded:', { 
    allowedChannels: allowedChannels.length, 
    useSubscriptions 
  });
  
  // Detect subscriptions
  await detectSubscriptions();
  
  // Process video elements including playlists and all shorts types
  const videoElements = document.querySelectorAll(`
    ytd-rich-item-renderer,
    ytd-video-renderer,
    ytd-grid-video-renderer,
    ytd-compact-video-renderer,
    ytd-reel-video-renderer,
    ytd-playlist-renderer,
    ytd-compact-playlist-renderer,
    ytd-grid-playlist-renderer,
    ytd-radio-renderer,
    ytd-reel-item-renderer,
    ytd-shorts-lockup-view-model-renderer,
    ytd-rich-shelf-renderer,
    [href*="/shorts/"],
    [class*="short"]
  `);

  console.log(`[Enhanced Filter] Processing ${videoElements.length} video elements`);
  videoElements.forEach(processElement);
  
  // Additional cleanup using direct removal (from youtube-filter-extension approach)
  const directRemovalSelectors = [
    'ytd-display-ad-renderer',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-ad-slot-renderer',
    'ytd-promoted-video-renderer',
    'ytd-compact-promoted-video-renderer',
    'ytd-rich-item-renderer[is-promoted="true"]',
    'ytd-video-renderer[is-ad="true"]',
    'ytd-rich-grid-media[is-promoted="true"]'
  ];
  
  let removedCount = 0;
  directRemovalSelectors.forEach(selector => {
    document.querySelectorAll(selector).forEach(el => {
      try {
        const container = el.closest('ytd-rich-item-renderer') || el;
        container.remove();
        removedCount++;
      } catch (e) {
        console.error('[Enhanced Filter] Error removing element:', e);
      }
    });
  });
  
  if (removedCount > 0) {
    console.log(`[Enhanced Filter] 🚫 Directly removed ${removedCount} ad elements`);
  }
  
  // Extra cleanup for any missed playlists (run every time)
  const missedPlaylists = document.querySelectorAll(`
    ytd-playlist-renderer:not([data-enhanced-processed]),
    ytd-compact-playlist-renderer:not([data-enhanced-processed]),
    ytd-grid-playlist-renderer:not([data-enhanced-processed]),
    ytd-radio-renderer:not([data-enhanced-processed])
  `);
  
  missedPlaylists.forEach(playlist => {
    playlist.setAttribute('data-enhanced-processed', 'true');
    processElement(playlist);
  });
  
  if (missedPlaylists.length > 0) {
    console.log(`[Enhanced Filter] 🔍 Processed ${missedPlaylists.length} additional playlist elements`);
  }
  
  // Extra cleanup for any missed shorts (run every time)
  const missedShorts = document.querySelectorAll(`
    ytd-reel-video-renderer:not([data-enhanced-processed]),
    ytd-reel-item-renderer:not([data-enhanced-processed]),
    ytd-shorts-lockup-view-model-renderer:not([data-enhanced-processed]),
    [href*="/shorts/"]:not([data-enhanced-processed]),
    [class*="short"]:not([data-enhanced-processed])
  `);
  
  missedShorts.forEach(short => {
    short.setAttribute('data-enhanced-processed', 'true');
    processElement(short);
  });
  
  if (missedShorts.length > 0) {
    console.log(`[Enhanced Filter] 🔍 Processed ${missedShorts.length} additional shorts elements`);
  }
}

// Enhanced mutation handling
function handleMutations(mutations) {
  let shouldFilter = false;
  
  for (const mutation of mutations) {
    if (mutation.addedNodes.length) {
      mutation.addedNodes.forEach(node => {
        if (node.nodeType === Node.ELEMENT_NODE) {
          // Check if it's a video element or contains video elements (including playlists and shorts)
          const videoSelectors = 'ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, ytd-reel-video-renderer, ytd-compact-video-renderer, ytd-playlist-renderer, ytd-compact-playlist-renderer, ytd-grid-playlist-renderer, ytd-radio-renderer, ytd-reel-item-renderer, ytd-shorts-lockup-view-model-renderer, ytd-rich-shelf-renderer, [href*="/shorts/"], [class*="short"]';
          
          if (node.matches(videoSelectors)) {
            processElement(node);
          } else {
            // Check for video elements inside the added node
            const videoElements = node.querySelectorAll(videoSelectors);
            if (videoElements.length > 0) {
              videoElements.forEach(processElement);
            }
          }
        }
      });
    }
  }
}

// Initialize function
async function initialize() {
  if (isInitialized) return;
  
  console.log('[Enhanced Filter] Initializing Enhanced YouTube Channel Filter...');
  
  // Wait for document to be ready
  if (!document.head || !document.body) {
    setTimeout(initialize, 100);
    return;
  }
  
  // Inject CSS for immediate ad blocking
  injectAdBlockingCSS();
  
  // Clean up existing observer
  if (observer) {
    observer.disconnect();
  }

  // Create new observer with requestAnimationFrame throttling (from youtube-filter-extension)
  observer = new MutationObserver((mutations) => {
    requestAnimationFrame(() => handleMutations(mutations));
  });

  // Start observing
  observer.observe(document.body, {
    childList: true,
    subtree: true
  });

  // Initial filter with delay to let page load
  setTimeout(filterContent, 1000);
  
  isInitialized = true;
  console.log('[Enhanced Filter] Initialization complete');
}

// Handle page navigation
let currentUrl = location.href;
function checkForNavigation() {
  if (location.href !== currentUrl) {
    currentUrl = location.href;
    console.log('[Enhanced Filter] Navigation detected:', currentUrl);
    isInitialized = false;
    setTimeout(initialize, 500);
    
    // If navigated to search page, trigger smart search
    if (isSearchPage()) {
      setTimeout(() => {
        const urlParams = new URLSearchParams(window.location.search);
        const query = urlParams.get('search_query');
        
        if (query) {
          console.log(`[Enhanced Filter] 🔍 Auto-triggering smart search for: "${query}"`);
          
          // Send message to background to perform smart search
          chrome.runtime.sendMessage({
            action: 'searchInSubscribed',
            query: query
          }, (response) => {
            if (response && response.success) {
              console.log(`[Enhanced Filter] ✅ Auto search completed for ${response.searchedChannels} channels`);
            } else {
              console.log('[Enhanced Filter] ❌ Auto search failed:', response?.error);
            }
          });
        }
      }, 2000); // Wait 2 seconds for page to load
    }
  }
}

// Navigation checking (only when tab is active)
let navigationInterval;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearInterval(navigationInterval);
  } else {
    navigationInterval = setInterval(checkForNavigation, 1000);
  }
});

// Start the extension
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initialize);
} else {
  initialize();
}

// Start navigation checking
navigationInterval = setInterval(checkForNavigation, 1000);

// Listen for storage changes
chrome.storage.onChanged.addListener((changes) => {
  if (changes.allowedChannels || changes.useSubscriptions || changes.subscribedChannelsList) {
    console.log('[Enhanced Filter] Settings/subscriptions changed, re-filtering...');
    filterContent();
  }
});

// Listen for messages from background script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'subscriptionsUpdated') {
    console.log(`[Enhanced Filter] 📥 Received ${message.subscriptions.length} updated subscriptions from background`);
    
    // Update local subscribed channels
    subscribedChannels.clear();
    message.subscriptions.forEach(channel => {
      subscribedChannels.add(channel);
    });
    
    // Re-filter content with new subscriptions
    filterContent();
    sendResponse({ success: true });
  }
  
  if (message.action === 'searchInSubscribedRequest') {
    // Extract search query from current URL
    const urlParams = new URLSearchParams(window.location.search);
    const query = urlParams.get('search_query');
    
    if (query) {
      console.log(`[Enhanced Filter] 🔍 Requesting background search for: "${query}"`);
      
      // Send message to background to perform smart search
      chrome.runtime.sendMessage({
        action: 'searchInSubscribed',
        query: query
      }, (response) => {
        if (response && response.success) {
          console.log(`[Enhanced Filter] ✅ Background search completed for ${response.searchedChannels} channels`);
        } else {
          console.log('[Enhanced Filter] ❌ Background search failed:', response?.error);
        }
      });
    }
    
    sendResponse({ success: true });
  }
});

// Global functions for debugging
window.enhancedFilterDebug = {
  detectSubscriptions: () => {
    detectSubscriptions();
    return Array.from(subscribedChannels);
  },
  filterContent: filterContent,
  getState: () => ({
    allowedChannels,
    useSubscriptions,
    subscribedChannels: Array.from(subscribedChannels),
    isInitialized,
    currentUrl
  }),
  forceFullSubscriptionUpdate: async () => {
    console.log('[Enhanced Filter] 🔄 FORCING comprehensive subscription update...');
    
    // Clear current subscriptions
    subscribedChannels.clear();
    
    // Method 1: Try to get from current sidebar (if available)
    let sidebarFound = 0;
    const sidebarSections = document.querySelectorAll('ytd-guide-section-renderer');
    
    sidebarSections.forEach(section => {
      const sectionTitle = section.querySelector('#header yt-formatted-string, #header #title');
      if (sectionTitle && sectionTitle.textContent.trim().toLowerCase() === 'subscriptions') {
        const subscriptionLinks = section.querySelectorAll('ytd-guide-entry-renderer a[href*="/@"], ytd-guide-entry-renderer a[href*="/channel/"]');
        subscriptionLinks.forEach(link => {
          const channelName = link.textContent.trim();
          if (channelName && channelName.length > 2) {
            subscribedChannels.add(channelName);
            sidebarFound++;
          }
        });
      }
    });
    
    console.log(`[Enhanced Filter] Found ${sidebarFound} channels from sidebar`);
    
    // Method 2: Request background script to do comprehensive collection
    try {
      const bgResult = await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ action: 'fetchSubscriptions' }, (response) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(response);
          }
        });
      });
      
      if (bgResult.success) {
        console.log(`[Enhanced Filter] Background script collected ${bgResult.count} subscriptions`);
      } else {
        console.log('[Enhanced Filter] Background script failed:', bgResult.error);
      }
    } catch (error) {
      console.log('[Enhanced Filter] Could not request background update:', error.message);
    }
    
    // Method 3: If we're on subscriptions page, collect everything visible + scroll
    if (window.location.pathname === '/feed/subscriptions') {
      console.log('[Enhanced Filter] On subscriptions page - doing comprehensive collection...');
      
      const pageChannels = new Set();
      let scrollAttempts = 0;
      const maxScrolls = 20;
      
      const collectVisible = () => {
        const selectors = [
          'ytd-video-renderer #channel-name a',
          'ytd-rich-item-renderer #channel-name a',
          'ytd-video-renderer #text > a',
          'ytd-rich-item-renderer #text > a',
          '.ytd-channel-name a'
        ];
        
        let found = 0;
        selectors.forEach(selector => {
          document.querySelectorAll(selector).forEach(element => {
            const channelName = element.textContent.trim();
            if (channelName && channelName.length > 2 && !pageChannels.has(channelName)) {
              pageChannels.add(channelName);
              subscribedChannels.add(channelName);
              found++;
            }
          });
        });
        return found;
      };
      
      // Initial collection
      collectVisible();
      console.log(`[Enhanced Filter] Initial page collection: ${pageChannels.size} channels`);
      
      // Scroll and collect more
      while (scrollAttempts < maxScrolls) {
        const beforeScroll = pageChannels.size;
        window.scrollTo(0, document.documentElement.scrollHeight);
        
        await new Promise(resolve => setTimeout(resolve, 1500));
        
        const newFound = collectVisible();
        console.log(`[Enhanced Filter] Scroll ${scrollAttempts + 1}: Found ${newFound} new, total: ${pageChannels.size}`);
        
        if (pageChannels.size === beforeScroll && scrollAttempts > 3) {
          console.log('[Enhanced Filter] No new channels found, stopping scroll');
          break;
        }
        
        scrollAttempts++;
      }
      
      // Store the complete collection
      if (pageChannels.size > 0) {
        try {
          const finalList = Array.from(pageChannels);
          await new Promise((resolve, reject) => {
            chrome.storage.sync.set({ 
              subscribedChannelsList: finalList,
              lastSubscriptionUpdate: Date.now(),
              lastManualUpdate: Date.now()
            }, () => chrome.runtime.lastError ? reject(chrome.runtime.lastError) : resolve());
          });
          
          console.log(`[Enhanced Filter] ✅ STORED ${finalList.length} complete subscriptions:`, finalList);
        } catch (error) {
          console.log('[Enhanced Filter] ❌ Failed to store complete subscriptions:', error);
        }
      }
    }
    
    // Final result
    const totalFound = subscribedChannels.size;
    console.log(`[Enhanced Filter] 🎯 FORCE UPDATE COMPLETE: ${totalFound} total subscriptions loaded`);
    
    // Re-filter content immediately
    await filterContent();
    
    return { 
      success: true, 
      total: totalFound, 
      channels: Array.from(subscribedChannels),
      fromSidebar: sidebarFound,
      fromPage: window.location.pathname === '/feed/subscriptions' ? 'yes' : 'no'
    };
  },
  updateSubscriptionsFromPage: async () => {
    console.log('[Enhanced Filter] 🔄 Manual subscription update requested...');
    if (window.location.pathname !== '/feed/subscriptions') {
      console.log('[Enhanced Filter] ❌ Please navigate to youtube.com/feed/subscriptions first');
      return { error: 'Not on subscriptions page' };
    }
    
    const channels = new Set();
    const channelElements = document.querySelectorAll('ytd-video-renderer #channel-name a, ytd-rich-item-renderer #channel-name a');
    
    channelElements.forEach(element => {
      const channelName = element.textContent.trim();
      if (channelName && channelName.length > 2) {
        channels.add(channelName);
      }
    });
    
    if (channels.size > 0) {
      try {
        const subscriptionsList = Array.from(channels);
        await new Promise((resolve, reject) => {
          chrome.storage.sync.set({ 
            subscribedChannelsList: subscriptionsList,
            lastSubscriptionUpdate: Date.now()
          }, () => chrome.runtime.lastError ? reject(chrome.runtime.lastError) : resolve());
        });
        
        console.log(`[Enhanced Filter] ✅ Updated ${subscriptionsList.length} subscriptions:`, subscriptionsList);
        return { success: true, count: subscriptionsList.length, channels: subscriptionsList };
      } catch (error) {
        console.log('[Enhanced Filter] ❌ Failed to store subscriptions:', error);
        return { error: error.message };
      }
    } else {
      console.log('[Enhanced Filter] ❌ No subscriptions found on page');
      return { error: 'No subscriptions found' };
    }
  },
  debugSearchResults: () => {
    console.log('[Debug] Current page:', window.location.href);
    console.log('[Debug] Is search page:', isSearchPage());
    console.log('[Debug] Subscribed channels:', Array.from(subscribedChannels));
    console.log('[Debug] Allowed channels:', allowedChannels);
    
    const videoElements = document.querySelectorAll(`
      ytd-rich-item-renderer,
      ytd-video-renderer,
      ytd-playlist-renderer,
      ytd-reel-item-renderer
    `);
    
    console.log(`[Debug] Found ${videoElements.length} elements on page`);
    
    videoElements.forEach((el, index) => {
      const channelElement = el.querySelector(`
        #channel-name a,
        .ytd-channel-name a,
        ytd-playlist-byline-renderer a,
        [href*='@'] a,
        [href*='channel'] a
      `);
      
      if (channelElement) {
        const channelName = channelElement.textContent.trim();
        const isSubscribed = subscribedChannels.has(channelName);
        const isAllowed = allowedChannels.includes(channelName);
        const isVisible = el.style.display !== 'none';
        
        console.log(`[Debug] Element ${index + 1}:`, {
          channelName,
          isSubscribed,
          isAllowed,
          isVisible,
          elementType: el.tagName,
          style: el.style.display
        });
      } else {
        console.log(`[Debug] Element ${index + 1}: No channel info found`, el.tagName);
      }
    });
  }
};

console.log('[Enhanced Filter] Enhanced YouTube Channel Filter loaded successfully');
console.log('[Enhanced Filter] Debug functions available: window.enhancedFilterDebug');