require('dotenv').config();
const { GoogleGenerativeAI } = require("@google/generative-ai");

async function runTest() {
  try {
    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY.trim());

    // Using the exact model name found in your list
    const model = genAI.getGenerativeModel(
      { model: "gemini-3-flash-preview" },
      { apiVersion: 'v1beta' }
    );

    console.log("Testing with gemini-3-flash-preview...");
    const result = await model.generateContent("Hello! Reply with 'AI ACTIVE' if you are working.");
    const response = await result.response;
    console.log("✅ SUCCESS:", response.text());

  } catch (error) {
    console.error("❌ ERROR:", error.message);
  }
}

runTest();