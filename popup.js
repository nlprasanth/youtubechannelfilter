document.addEventListener('DOMContentLoaded', () => {
  // DOM elements
  const channelInput = document.getElementById('channelInput');
  const addButton = document.getElementById('addChannel');
  const channelsList = document.getElementById('channelsList');
  const detectButton = document.getElementById('detectChannels');
  const useSubscriptionsCheckbox = document.getElementById('useSubscriptions');
  const statusDiv = document.getElementById('status');
  const detectedCountDiv = document.getElementById('detectedCount');
  const allowedCountDiv = document.getElementById('allowedCount');

  let currentChannels = [];
  let isDetecting = false;

  // Update status with styling
  function updateStatus(message, type = 'info') {
    statusDiv.textContent = message;
    statusDiv.className = `status ${type}`;
  }

  // Update counters
  function updateCounters() {
    allowedCountDiv.textContent = currentChannels.length;
    // Detected count will be updated by detection function
  }

  // Extract channel ID/name from URL (enhanced from youtube-filter-extension)
  function extractChannelInfo(input) {
    try {
      // If it's a URL
      if (input.includes('youtube.com')) {
        const url = new URL(input);
        const pathParts = url.pathname.split('/');
        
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
      } else {
        // Treat as channel name
        return input.trim();
      }
    } catch (error) {
      console.error('Error extracting channel info:', error);
      return input.trim();
    }
  }

  // Load and display channels
  function loadChannels() {
    chrome.storage.sync.get(['allowedChannels', 'useSubscriptions'], (result) => {
      currentChannels = result.allowedChannels || [];
      useSubscriptionsCheckbox.checked = result.useSubscriptions !== false;
      
      updateChannelList();
      updateCounters();
      updateStatus(`Loaded ${currentChannels.length} manual channels`);
    });
  }

  // Update channel list UI
  function updateChannelList() {
    channelsList.innerHTML = '';
    
    if (currentChannels.length === 0) {
      channelsList.innerHTML = '<div class="empty-state">No manually allowed channels yet</div>';
      return;
    }
    
    currentChannels.forEach(channel => {
      const li = document.createElement('li');
      li.className = 'channel-item';
      
      const nameSpan = document.createElement('span');
      nameSpan.className = 'channel-name';
      nameSpan.textContent = channel;
      nameSpan.title = channel;
      
      const removeBtn = document.createElement('button');
      removeBtn.className = 'remove-btn';
      removeBtn.textContent = '✕';
      removeBtn.onclick = () => removeChannel(channel);
      
      li.appendChild(nameSpan);
      li.appendChild(removeBtn);
      channelsList.appendChild(li);
    });
  }

  // Add channel
  function addChannel() {
    const input = channelInput.value.trim();
    if (!input) {
      updateStatus('Please enter a channel name or URL', 'error');
      return;
    }

    const channelInfo = extractChannelInfo(input);
    
    if (!channelInfo) {
      updateStatus('Invalid channel information', 'error');
      return;
    }

    if (currentChannels.includes(channelInfo)) {
      updateStatus('Channel already exists', 'error');
      return;
    }

    currentChannels.push(channelInfo);
    chrome.storage.sync.set({ allowedChannels: currentChannels }, () => {
      updateChannelList();
      updateCounters();
      channelInput.value = '';
      updateStatus(`Added "${channelInfo}"`, 'success');
    });
  }

  // Remove channel
  function removeChannel(channelInfo) {
    currentChannels = currentChannels.filter(ch => ch !== channelInfo);
    chrome.storage.sync.set({ allowedChannels: currentChannels }, () => {
      updateChannelList();
      updateCounters();
      updateStatus(`Removed "${channelInfo}"`, 'success');
    });
  }

  // Detect subscriptions
  function detectSubscriptions() {
    if (isDetecting) return;
    
    isDetecting = true;
    detectButton.disabled = true;
    detectButton.innerHTML = '⏳ <span>Detecting...</span>';
    updateStatus('Detecting subscriptions...', 'info');
    
    // Get current active tab
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs[0] || !tabs[0].url.includes('youtube.com')) {
        updateStatus('Please navigate to YouTube first', 'error');
        resetDetectButton();
        return;
      }
      
      // Execute detection script
      chrome.tabs.executeScript(tabs[0].id, {
        code: `
          if (typeof window.enhancedFilterDebug === 'object') {
            const result = window.enhancedFilterDebug.detectSubscriptions();
            { detected: result.length, channels: result };
          } else {
            { error: 'Extension not loaded on this page' };
          }
        `
      }, (result) => {
        if (chrome.runtime.lastError) {
          updateStatus('Error: Could not detect subscriptions', 'error');
          console.error(chrome.runtime.lastError);
        } else if (result && result[0]) {
          const data = result[0];
          if (data.error) {
            updateStatus(data.error, 'error');
          } else {
            detectedCountDiv.textContent = data.detected || 0;
            updateStatus(`Detected ${data.detected || 0} subscribed channels!`, 'success');
            
            // Also trigger content script filtering
            chrome.tabs.executeScript(tabs[0].id, {
              code: `
                if (typeof window.enhancedFilterDebug === 'object') {
                  window.enhancedFilterDebug.filterContent();
                }
              `
            });
          }
        } else {
          updateStatus('Detection completed - check YouTube page', 'info');
        }
        
        resetDetectButton();
      });
    });
  }

  // Reset detect button
  function resetDetectButton() {
    isDetecting = false;
    detectButton.disabled = false;
    detectButton.innerHTML = '🔄 <span>Detect Subscriptions Now</span>';
  }

  // Event listeners
  addButton.addEventListener('click', addChannel);
  
  channelInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      addChannel();
    }
  });

  detectButton.addEventListener('click', detectSubscriptions);

  useSubscriptionsCheckbox.addEventListener('change', () => {
    chrome.storage.sync.set({ 
      useSubscriptions: useSubscriptionsCheckbox.checked 
    }, () => {
      updateStatus(
        useSubscriptionsCheckbox.checked 
          ? 'Subscription detection enabled' 
          : 'Subscription detection disabled',
        'success'
      );
    });
  });

  // Listen for storage changes
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.allowedChannels) {
      currentChannels = changes.allowedChannels.newValue || [];
      updateChannelList();
      updateCounters();
    }
  });

  // Load initial data
  loadChannels();

  // Auto-detect subscriptions when popup opens if on YouTube
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0] && tabs[0].url.includes('youtube.com')) {
      // Get current state from content script
      chrome.tabs.executeScript(tabs[0].id, {
        code: `
          if (typeof window.enhancedFilterDebug === 'object') {
            const state = window.enhancedFilterDebug.getState();
            { 
              detectedCount: state.subscribedChannels.length,
              isInitialized: state.isInitialized
            };
          } else {
            { detectedCount: 0, isInitialized: false };
          }
        `
      }, (result) => {
        if (result && result[0]) {
          const data = result[0];
          detectedCountDiv.textContent = data.detectedCount || 0;
          
          if (data.isInitialized) {
            updateStatus('Extension active and running', 'success');
          } else {
            updateStatus('Extension loading...', 'info');
          }
        }
      });
    }
  });
});