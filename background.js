// Enhanced Background Script - Combining best practices from both projects

// Listen for installation
chrome.runtime.onInstalled.addListener(() => {
  console.log('[Enhanced Background] Extension installed/updated');
  
  // Initialize storage with default values (from youtube-filter-extension)
  chrome.storage.sync.get(['allowedChannels', 'useSubscriptions'], (result) => {
    const updates = {};
    
    if (!result.allowedChannels) {
      updates.allowedChannels = [];
      console.log('[Enhanced Background] Initialized allowedChannels to empty array');
    }
    
    if (result.useSubscriptions === undefined) {
      updates.useSubscriptions = true;
      console.log('[Enhanced Background] Initialized useSubscriptions to true');
    }
    
    if (Object.keys(updates).length > 0) {
      chrome.storage.sync.set(updates);
    }
  });
});

// Handle messages from content script or popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('[Enhanced Background] Received message:', request);
  
  if (request.action === 'getSettings') {
    chrome.storage.sync.get(['allowedChannels', 'useSubscriptions'], (result) => {
      sendResponse({
        allowedChannels: result.allowedChannels || [],
        useSubscriptions: result.useSubscriptions !== false
      });
    });
    return true; // Keep message channel open for async response
  }
  
  if (request.action === 'updateSettings') {
    chrome.storage.sync.set(request.settings, () => {
      console.log('[Enhanced Background] Settings updated:', request.settings);
      sendResponse({ success: true });
    });
    return true;
  }
  
  if (request.action === 'addChannel') {
    chrome.storage.sync.get(['allowedChannels'], (result) => {
      const channels = result.allowedChannels || [];
      if (!channels.includes(request.channel)) {
        channels.push(request.channel);
        chrome.storage.sync.set({ allowedChannels: channels }, () => {
          console.log('[Enhanced Background] Added channel:', request.channel);
          sendResponse({ success: true, channels });
        });
      } else {
        sendResponse({ success: false, error: 'Channel already exists' });
      }
    });
    return true;
  }
  
  if (request.action === 'removeChannel') {
    chrome.storage.sync.get(['allowedChannels'], (result) => {
      const channels = result.allowedChannels || [];
      const updatedChannels = channels.filter(ch => ch !== request.channel);
      chrome.storage.sync.set({ allowedChannels: updatedChannels }, () => {
        console.log('[Enhanced Background] Removed channel:', request.channel);
        sendResponse({ success: true, channels: updatedChannels });
      });
    });
    return true;
  }
  
  if (request.action === 'fetchSubscriptions') {
    fetchSubscriptions().then(result => {
      sendResponse(result);
    });
    return true;
  }
  
  if (request.action === 'searchInSubscribed') {
    searchInSubscribedChannels(request.query).then(result => {
      sendResponse(result);
    });
    return true;
  }
});

// Handle storage changes and notify content scripts
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'sync') {
    console.log('[Enhanced Background] Storage changed:', changes);
    
    // Notify all YouTube tabs about settings changes
    chrome.tabs.query({ url: '*://*.youtube.com/*' }, (tabs) => {
      tabs.forEach(tab => {
        chrome.tabs.sendMessage(tab.id, {
          action: 'settingsChanged',
          changes: changes
        }).catch(() => {
          // Ignore errors if content script not loaded
        });
      });
    });
  }
});

// Handle tab updates to inject content script if needed
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url && tab.url.includes('youtube.com')) {
    console.log('[Enhanced Background] YouTube tab loaded:', tab.url);
    
    // Optionally, we could inject additional scripts here if needed
    // For now, content script is injected via manifest
  }
});

// Enhanced background subscription fetching with active tab navigation
async function fetchSubscriptions() {
  console.log('[Enhanced Background] 🔄 Fetching all subscriptions using active tab navigation...');
  
  try {
    // Get all YouTube tabs
    const tabs = await new Promise(resolve => {
      chrome.tabs.query({ url: '*://*.youtube.com/*' }, resolve);
    });
    
    if (tabs.length === 0) {
      throw new Error('No YouTube tabs found. Please open YouTube.');
    }
    
    // Use the first YouTube tab (or create one if needed)
    let targetTab = tabs[0];
    
    // Navigate to subscriptions page and wait for load
    await new Promise((resolve, reject) => {
      chrome.tabs.update(targetTab.id, { 
        url: 'https://www.youtube.com/feed/subscriptions',
        active: false // Don't make the tab active to avoid disrupting user
      }, (updatedTab) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        
        // Wait for tab to finish loading
        const checkComplete = () => {
          chrome.tabs.get(updatedTab.id, (tab) => {
            if (tab.status === 'complete') {
              resolve(tab);
            } else {
              setTimeout(checkComplete, 500);
            }
          });
        };
        
        setTimeout(checkComplete, 1000); // Initial delay
      });
    });
    
    // Wait additional time for dynamic content to load
    await new Promise(resolve => setTimeout(resolve, 3000));
    
    // Execute script to collect ALL subscriptions with scrolling
    const result = await new Promise((resolve, reject) => {
      chrome.tabs.executeScript(targetTab.id, {
        code: `
          (async function collectAllSubscriptions() {
            console.log('[Background Fetch] Starting comprehensive subscription collection...');
            const allSubscriptions = new Set();
            let scrollAttempts = 0;
            const maxScrollAttempts = 50; // Increased to handle more subscriptions
            let lastHeight = 0;
            
            // Function to collect visible subscriptions
            function collectVisibleSubscriptions() {
              const selectors = [
                'ytd-video-renderer #channel-name a',
                'ytd-rich-item-renderer #channel-name a',
                'ytd-video-renderer #text > a',
                'ytd-rich-item-renderer #text > a',
                '.ytd-channel-name a',
                '#byline-container a',
                'ytd-video-meta-block #channel-name a'
              ];
              
              let found = 0;
              selectors.forEach(selector => {
                const elements = document.querySelectorAll(selector);
                elements.forEach(element => {
                  const channelName = element.textContent.trim();
                  if (channelName && channelName.length > 2 && !allSubscriptions.has(channelName)) {
                    allSubscriptions.add(channelName);
                    found++;
                    console.log('[Background Fetch] Found subscription:', channelName);
                  }
                });
              });
              
              return found;
            }
            
            // Initial collection
            collectVisibleSubscriptions();
            console.log('[Background Fetch] Initial collection found:', allSubscriptions.size, 'subscriptions');
            
            // Scroll to load more content
            while (scrollAttempts < maxScrollAttempts) {
              const currentHeight = document.documentElement.scrollHeight;
              
              if (currentHeight === lastHeight && scrollAttempts > 3) {
                console.log('[Background Fetch] No more content to load after', scrollAttempts, 'attempts');
                break;
              }
              
              lastHeight = currentHeight;
              
              // Scroll to bottom
              window.scrollTo(0, document.documentElement.scrollHeight);
              
              // Wait for content to load
              await new Promise(resolve => setTimeout(resolve, 1500));
              
              // Collect newly loaded subscriptions
              const newFound = collectVisibleSubscriptions();
              console.log('[Background Fetch] Scroll', scrollAttempts + 1, ': Found', newFound, 'new subscriptions. Total:', allSubscriptions.size);
              
              scrollAttempts++;
              
              // If we found a significant number of subscriptions and haven't found new ones in a while, we might be done
              if (allSubscriptions.size > 50 && newFound === 0 && scrollAttempts > 10) {
                console.log('[Background Fetch] Likely reached end of subscriptions list');
                break;
              }
            }
            
            const finalList = Array.from(allSubscriptions);
            console.log('[Background Fetch] Final collection completed:', finalList.length, 'total subscriptions');
            
            return {
              success: true,
              subscriptions: finalList,
              count: finalList.length
            };
          })();
        `
      }, (results) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (results && results[0]) {
          resolve(results[0]);
        } else {
          reject(new Error('No results from subscription collection script'));
        }
      });
    });
    
    if (result.success && result.subscriptions.length > 0) {
      // Store the comprehensive subscriptions list
      await new Promise((resolve, reject) => {
        chrome.storage.sync.set({ 
          subscribedChannelsList: result.subscriptions,
          lastSubscriptionUpdate: Date.now(),
          lastFullUpdate: Date.now()
        }, () => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve();
          }
        });
      });
      
      console.log(`[Enhanced Background] ✅ Successfully updated ${result.count} subscriptions via background fetch`);
      
      // Notify all YouTube tabs about the comprehensive update
      const allTabs = await new Promise(resolve => {
        chrome.tabs.query({ url: '*://*.youtube.com/*' }, resolve);
      });
      
      allTabs.forEach(tab => {
        chrome.tabs.sendMessage(tab.id, {
          action: 'subscriptionsUpdated',
          subscriptions: result.subscriptions
        }).catch(() => {
          // Ignore errors if content script not loaded
        });
      });
      
      return { success: true, count: result.count };
    } else {
      throw new Error('No subscriptions found or collection failed');
    }
    
  } catch (error) {
    console.log('[Enhanced Background] ❌ Failed to fetch subscriptions via background:', error.message);
    
    // Fallback to previous method if tab-based approach fails
    console.log('[Enhanced Background] 🔄 Attempting fallback fetch method...');
    try {
      const response = await fetch('https://www.youtube.com/feed/subscriptions', {
        credentials: 'include',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
      });
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      
      const html = await response.text();
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, 'text/html');
      
      const channelElements = doc.querySelectorAll('ytd-video-renderer #channel-name a, ytd-rich-item-renderer #channel-name a');
      const subscriptions = new Set();
      
      channelElements.forEach(element => {
        const channelName = element.textContent.trim();
        if (channelName && channelName.length > 2) {
          subscriptions.add(channelName);
        }
      });
      
      if (subscriptions.size > 0) {
        const subscriptionsList = Array.from(subscriptions);
        
        await new Promise((resolve, reject) => {
          chrome.storage.sync.set({ 
            subscribedChannelsList: subscriptionsList,
            lastSubscriptionUpdate: Date.now()
          }, () => {
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message));
            } else {
              resolve();
            }
          });
        });
        
        console.log(`[Enhanced Background] ✅ Fallback method updated ${subscriptionsList.length} subscriptions`);
        return { success: true, count: subscriptionsList.length };
      } else {
        throw new Error('No subscriptions found in fallback method');
      }
      
    } catch (fallbackError) {
      console.log('[Enhanced Background] ❌ Fallback method also failed:', fallbackError.message);
      return { error: `Primary method failed: ${error.message}. Fallback also failed: ${fallbackError.message}` };
    }
  }
}

// Start background subscription fetching
function startSubscriptionFetching() {
  // Fetch immediately on startup
  setTimeout(fetchSubscriptions, 5000); // Wait 5 seconds after startup
  
  // Then fetch every 5 minutes
  setInterval(fetchSubscriptions, 5 * 60 * 1000); // 5 minutes
  
  console.log('[Enhanced Background] 🔄 Background subscription fetching started (every 5 minutes)');
}

// Smart search functionality
async function searchInSubscribedChannels(query) {
  console.log(`[Enhanced Background] 🔍 Searching for "${query}" in subscribed channels...`);
  
  try {
    // Get stored subscriptions
    const result = await new Promise(resolve => {
      chrome.storage.sync.get(['subscribedChannelsList'], resolve);
    });
    
    const subscriptions = result.subscribedChannelsList || [];
    if (subscriptions.length === 0) {
      throw new Error('No subscribed channels found');
    }
    
    // Create search URLs for each subscribed channel
    const searchPromises = subscriptions.slice(0, 10).map(async (channelName) => { // Limit to first 10 for performance
      try {
        const channelSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query + ' channel:' + channelName)}`;
        const response = await fetch(channelSearchUrl, {
          credentials: 'include',
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          }
        });
        
        if (response.ok) {
          return { channel: channelName, success: true };
        } else {
          return { channel: channelName, success: false };
        }
      } catch (error) {
        return { channel: channelName, success: false, error: error.message };
      }
    });
    
    const results = await Promise.all(searchPromises);
    const successfulSearches = results.filter(r => r.success);
    
    console.log(`[Enhanced Background] ✅ Searched ${successfulSearches.length}/${subscriptions.length} subscribed channels`);
    return { success: true, searchedChannels: successfulSearches.length };
    
  } catch (error) {
    console.log('[Enhanced Background] ❌ Search in subscribed channels failed:', error.message);
    return { error: error.message };
  }
}

console.log('[Enhanced Background] Enhanced YouTube Filter background script loaded');

// Start the background subscription fetching
startSubscriptionFetching();