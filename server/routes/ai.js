const express = require('express');
const router = express.Router();
const { askGemini } = require('../gemini');

// POST /api/ai/chat
router.post('/chat', async (req, res) => {
  const prompt = req.body?.prompt?.trim();

  if (!prompt) {
    return res.status(400).json({
      error: 'Prompt is required and cannot be empty.',
    });
  }

  try {
    console.log('🧠 Prompt received at /api/ai/chat:', prompt);

    const response = await askGemini(prompt);

    if (!response || response.startsWith('Error:')) {
      console.error('❌ Gemini Error Response:', response);
      return res.status(500).json({
        error: response || 'Unknown error from Gemini API.',
      });
    }

    console.log('✅ Gemini AI Response:', response);

    res.status(200).json({ success: true, response });

  } catch (err) {
    console.error('🔥 AI route unexpected error:', err);
    res.status(500).json({
      success: false,
      error: 'Failed to get AI response. Please check server logs.',
    });
  }
});

module.exports = router;
