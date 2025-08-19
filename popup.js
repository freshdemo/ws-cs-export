document.getElementById("export").addEventListener("click", async () => {
  console.log("Export button clicked");
  
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (!tab) {
      alert("No active tab found");
      return;
    }
    
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        console.log("Starting comprehensive export...");
        
        // More aggressive transaction finder
        function findAllTransactions() {
          // Try multiple selectors
          const selectors = [
            'div.goMPYj',
            '[data-testid*="transaction"]',
            '[data-testid*="trade"]',
            '[data-testid*="order"]',
            'div[class*="transaction"]',
            'div[class*="trade"]',
            'div[class*="order"]'
          ];
          
          for (const selector of selectors) {
            const elements = document.querySelectorAll(selector);
            if (elements.length > 0) {
              console.log(`Found ${elements.length} transactions with selector: ${selector}`);
              return Array.from(elements);
            }
          }
          
          // Aggressive fallback - find ANY div with transaction-like content
          const allDivs = Array.from(document.querySelectorAll('div'));
          const transactionDivs = allDivs.filter(div => {
            const text = div.innerText || '';
            
            // Must have some content
            if (text.length < 20) return false;
            
            // Look for transaction indicators (very broad)
            const indicators = [
              'transfer', 'deposit', 'withdrawal', 'withdraw', 'buy', 'sell', 'trade',
              'btc', 'eth', 'usd', 'cad', 'eur', 'usdt', 'usdc',
              '$', 'completed', 'pending', 'failed', 'filled',
              'market', 'limit', 'bonus', 'earnings', 'fee'
            ];
            
            const lowerText = text.toLowerCase();
            const hasIndicator = indicators.some(indicator => lowerText.includes(indicator));
            
            // Also check for number patterns (amounts, dates, times)
            const hasNumbers = /\d/.test(text);
            
            return hasIndicator && hasNumbers;
          });
          
          console.log(`Fallback found ${transactionDivs.length} potential transactions`);
          return transactionDivs;
        }
        
        // Comprehensive parser
        function parseTransactionComprehensive(element, index) {
          const text = element.innerText || element.textContent || '';
          const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
          
          // Debug first few
          if (index < 5) {
            console.log(`Transaction ${index}:`, lines);
          }
          
          const data = {
            Asset: '',
            Type: '',
            Status: '',
            Date: '',
            Time: '',
            Quantity: '',
            UnitPrice: '',
            Fee: '',
            Total: '',
            Account: ''
          };
          
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const nextLine = lines[i + 1] || '';
            const prevLine = lines[i - 1] || '';
            
            // Extract ALL the different types of data we see
            
            // Asset symbols (crypto or fiat)
            if (!data.Asset) {
              if (/^(BTC|ETH|LTC|ADA|DOT|LINK|UNI|AAVE|SOL|AVAX|MATIC|USDT|USDC|USD|CAD|EUR|GBP)$/i.test(line)) {
                data.Asset = line.toUpperCase();
              }
              // Trading pairs
              else if (/^[A-Z]{2,5}\/[A-Z]{2,5}$/i.test(line)) {
                data.Asset = line.toUpperCase();
              }
            }
            
            // Transaction types (very broad)
            if (!data.Type) {
              const typePatterns = [
                /^(market buy|market sell|limit buy|limit sell)$/i,
                /^(buy|sell)$/i,
                /^(transfer in|transfer out|transfer)$/i,
                /^(deposit|withdrawal|withdraw)$/i,
                /^(earnings|bonus|fee|reward)$/i
              ];
              
              for (const pattern of typePatterns) {
                if (pattern.test(line)) {
                  data.Type = line;
                  break;
                }
              }
            }
            
            // Status
            if (!data.Status) {
              if (/^(completed|pending|failed|filled|cancelled|success|processing)$/i.test(line)) {
                data.Status = line;
              }
            }
            
            // Dates (multiple formats)
            if (!data.Date) {
              if (/\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}-\d{1,2}-\d{4}|\w{3}\s+\d{1,2},?\s+\d{4}/.test(line)) {
                data.Date = line;
              }
            }
            
            // Times
            if (!data.Time) {
              if (/\d{1,2}:\d{2}(:\d{2})?(\s?(am|pm))?/i.test(line)) {
                data.Time = line;
              }
            }
            
            // Quantity x Price patterns
            const qtyPriceMatch = line.match(/([\d.,]+)\s+([A-Z]{2,5})\s+x\s+\$?([\d,]+\.?\d*)/i);
            if (qtyPriceMatch) {
              data.Quantity = qtyPriceMatch[1];
              if (!data.Asset) data.Asset = qtyPriceMatch[2];
              data.UnitPrice = qtyPriceMatch[3].replace(/,/g, '');
            }
            
            // Dollar amounts (be very inclusive)
            const dollarMatch = line.match(/\$?([\d,]+\.?\d*)/);
            if (dollarMatch) {
              const amount = dollarMatch[1].replace(/,/g, '');
              const numAmount = parseFloat(amount);
              
              if (numAmount > 0) {
                // Assign based on context or if fields are empty
                if (prevLine.toLowerCase().includes('fee') || line.toLowerCase().includes('fee')) {
                  data.Fee = amount;
                } else if (!data.Total) {
                  data.Total = amount;
                } else if (!data.UnitPrice && numAmount > 100) {
                  data.UnitPrice = amount;
                }
              }
            }
            
            // Pure numbers (could be quantities)
            if (/^[\d.]+$/.test(line)) {
              const num = parseFloat(line);
              if (num > 0 && num < 10 && !data.Quantity) {
                data.Quantity = line;
              }
            }
            
            // Label-value pairs (check next line)
            if (nextLine) {
              const lowerLine = line.toLowerCase();
              if ((lowerLine.includes('type') || lowerLine === 'type:') && !data.Type) {
                data.Type = nextLine;
              }
              if ((lowerLine.includes('status') || lowerLine === 'status:') && !data.Status) {
                data.Status = nextLine;
              }
              if ((lowerLine.includes('asset') || lowerLine.includes('symbol')) && !data.Asset) {
                data.Asset = nextLine;
              }
              if (lowerLine.includes('quantity') && !data.Quantity) {
                data.Quantity = nextLine.replace(/[^\d.-]/g, '');
              }
              if (lowerLine.includes('price') && !data.UnitPrice) {
                data.UnitPrice = nextLine.replace(/[^\d.-]/g, '');
              }
            }
          }
          
          return data;
        }
        
        // Execute
        const transactions = findAllTransactions();
        console.log(`Found ${transactions.length} total transactions`);
        
        if (transactions.length === 0) {
          alert('No transactions found');
          return;
        }
        
        // Parse all transactions
        const data = transactions.map((tx, i) => parseTransactionComprehensive(tx, i));
        
        // Remove completely empty rows
        const filteredData = data.filter(row => {
          return Object.values(row).some(val => val && val.length > 0);
        });
        
        console.log(`Parsed ${filteredData.length} non-empty transactions`);
        console.log('Sample parsed data:', filteredData.slice(0, 3));
        
        // Create CSV
        const headers = ['Asset', 'Type', 'Status', 'Date', 'Time', 'Quantity', 'UnitPrice', 'Fee', 'Total', 'Account'];
        const csv = [
          headers.join(','),
          ...filteredData.map(row => headers.map(h => `"${(row[h] || '').toString()}"`).join(','))
        ].join('\n');
        
        console.log('CSV preview:', csv.substring(0, 500));
        
        // Download
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `transactions_${new Date().toISOString().split('T')[0]}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        alert(`Exported ${filteredData.length} transactions!`);
      }
    });
    
  } catch (error) {
    console.error("Error:", error);
    alert("Error: " + error.message);
  }
});