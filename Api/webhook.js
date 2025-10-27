// Vercel Serverless Function for Telegram Bot
// Path: api/webhook.js

// Dependencies ko import karein
const { Telegraf } = require('telegraf');
const fetch = require('node-fetch');

// Environment variables se keys uthaen
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

// Gemini API Configuration
const MODEL_NAME = 'gemini-2.5-flash-preview-09-2025';
const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent`;

// Telegraf bot instance
const bot = new Telegraf(BOT_TOKEN);

// Error handling ke liye utility function
async function fetchWithRetry(url, options, retries = 3) {
    for (let i = 0; i < retries; i++) {
        try {
            const response = await fetch(url, options);
            if (response.ok) return response;
            
            // Retry on server-side errors
            if (response.status >= 500) {
                const delay = Math.pow(2, i) * 1000;
                await new Promise(resolve => setTimeout(resolve, delay));
            } else {
                return response;
            }

        } catch (error) {
            if (i === retries - 1) throw error;
            const delay = Math.pow(2, i) * 1000;
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
    throw new Error("Failed to fetch after multiple retries.");
}


// Gemini API call function
async function getGeminiResponse(prompt) {
    const payload = {
        contents: [{ parts: [{ text: prompt }] }],
        // Google Search tool on karein (jo YouTube data bhi laata hai)
        tools: [{ "google_search": {} }],
    };

    try {
        const response = await fetchWithRetry(`${API_URL}?key=${GEMINI_API_KEY}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const result = await response.json();
        
        const generatedText = result.candidates?.[0]?.content?.parts?.[0]?.text;
        
        // Citations ko extract karein
        const sources = result.candidates?.[0]?.groundingMetadata?.groundingAttributions || [];
        
        let citationText = "";
        if (sources.length > 0) {
            citationText = "\n\n**Jaankari ke Strot (Sources):**\n";
            sources.slice(0, 3).forEach((attr, index) => {
                const uri = attr.web?.uri;
                const title = attr.web?.title || "Link";
                if (uri) {
                    citationText += `[${title.substring(0, 50)}...](${uri})\n`;
                }
            });
        }
        
        return { text: generatedText, citations: citationText };

    } catch (error) {
        console.error("Gemini API Error:", error.message);
        return { text: "Maaf kijiye, jaankari laane mein koi takleef hui.", citations: "" };
    }
}

// Bot ke commands
bot.command('start', (ctx) => {
    ctx.reply('Namaste! Main ek YouTube Video Analyst Bot hoon. Aap kisi bhi vishay par latest ya trending YouTube videos ke baare mein poochh sakte hain. Jaise: "Aaj ka trending khana banane ka video kaunsa hai?"');
});

// User ke har text message ko handle karein
bot.on('text', async (ctx) => {
    const prompt = ctx.message.text;
    
    if (!GEMINI_API_KEY) {
        return ctx.reply("Maaf kijiye, bot theek se configure nahi hai (GEMINI_API_KEY missing).");
    }

    try {
        // Typing indicator dikhaen
        ctx.sendChatAction('typing');

        const { text, citations } = await getGeminiResponse(prompt);
        
        // Jawab bhej dein
        if (text) {
            ctx.replyWithMarkdown(`${text}${citations}`, { disable_web_page_preview: false });
        } else {
            ctx.reply("Maaf kijiye, main is sawal ka jawab nahi dhoondh paya.");
        }

    } catch (error) {
        console.error("Telegram handling error:", error);
        ctx.reply("Ek unexpected error hua. Kripya phir se koshish karein.");
    }
});


// Vercel Webhook Handler
module.exports = async (req, res) => {
    try {
        // Agar BOT_TOKEN ya GEMINI_API_KEY set nahi hain, toh error dein
        if (!BOT_TOKEN || !GEMINI_API_KEY) {
            res.status(500).send('Keys are not configured. Please set TELEGRAM_BOT_TOKEN and GEMINI_API_KEY.');
            return;
        }

        // Telegram se aaye request ko process karein
        await bot.handleUpdate(req.body);
        
        // Response bhej dein (Zaroori hai ki response turant bheja jaaye)
        res.status(200).send('OK');
    } catch (error) {
        console.error('Webhook Error:', error);
        res.status(500).send('Internal Server Error');
    }
};
