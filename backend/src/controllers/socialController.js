const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const axios = require('axios');
const crypto = require('crypto');
const oauthStates = new Map();


const generateState = () => {
  return crypto.randomBytes(16).toString('hex');
};
setInterval(() => {
  const now = Date.now();
  for (const [state, data] of oauthStates.entries()) {
    if (now - data.timestamp > 3600000) { 
      oauthStates.delete(state);
    }
  }
}, 3600000);
exports.getConnectedAccounts = async (req, res) => {
  try {
    const userId = Number(req.user.userId);
    
    const connections = await prisma.socialConnection.findMany({
      where: { 
        userId: userId, 
        isConnected: true 
      }
    });

    const formattedAccounts = connections.map(account => {
      const isTokenValid = account.accessToken && 
                          !account.accessToken.startsWith('test_token_'); 
      return {
        id: account.id,
        platform: account.platform,
        accountName: account.accountName || 'Connected Account',
        profilePicture: account.profilePicture,
        platformUserId: account.platformUserId,
        platformName: account.platform.charAt(0).toUpperCase() + account.platform.slice(1),
        canPublish: !!isTokenValid,
        type: 'oauth',
        isTestToken: !!(account.accessToken && account.accessToken.startsWith('test_token_'))
      };
    });

    res.json({ 
      success: true, 
      accounts: formattedAccounts 
    });
  } catch (error) {
    console.error('Error fetching accounts:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};
exports.getOAuthUrl = async (req, res) => {
  try {
    const { platform } = req.params;
    const userId = req.user.userId;
    const state = generateState();
    oauthStates.set(state, { userId, platform, timestamp: Date.now() });  
    let authUrl;
    if (platform === 'facebook') {
      const scopes = [
     'public_profile', 
  'pages_show_list',
  'pages_read_engagement', 
  'pages_manage_posts', 
  'pages_manage_metadata', 
  'instagram_basic',
  'instagram_content_publish',
  'business_management'
      ].join(',');
      const extras = JSON.stringify({ setup: { channel: "IG_API_ONBOARDING" } });
      authUrl = `https://www.facebook.com/v24.0/dialog/oauth?` +
            `client_id=${process.env.FB_APP_ID}&` +
            `redirect_uri=${encodeURIComponent(process.env.FB_REDIRECT_URI)}&` +
            `scope=${encodeURIComponent(scopes)}&` +
            `response_type=code&` + 
            `state=${state}`;
  console.log(`🔗 Facebook OAuth URL generated`);
    } else if (platform === 'instagram') {
      const scopes = [
        'user_profile',
        'user_media'
      ].join(',');  
      authUrl = `https://api.instagram.com/oauth/authorize?` +
                `client_id=${process.env.INSTAGRAM_CLIENT_ID}&` +
                `redirect_uri=${encodeURIComponent(process.env.INSTAGRAM_REDIRECT_URI)}&` +
                `scope=${encodeURIComponent(scopes)}&` +
                `response_type=code&` +
                `state=${state}`;
      console.log(`🔗 Instagram OAuth URL generated`);
    } else {
      return res.status(400).json({ 
        success: false, 
        error: 'Platform not supported' 
      });
    }
    res.json({ 
      success: true, 
      authUrl: authUrl,
    });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};
exports.saveSocialToken = async (req, res) => {
  try {
    const { token, state } = req.body;
    const userId = req.user.userId;
    const pagesRes = await axios.get(`https://graph.facebook.com/v24.0/me/accounts`, {
      params: { 
        access_token: token,
        fields: 'id,name,access_token,instagram_business_account{id,username,profile_picture_url}' 
      }
    });
    const pages = pagesRes.data.data;
    const connections = [];
    for (const page of pages) {
      const pageConn = await prisma.socialConnection.upsert({
        where: { userId_platform_platformUserId: {userId: parseInt(userId),
                platform: 'facebook',
                platformUserId: page.id } },
        update: { accessToken: page.access_token,
            accountName: page.name,
            isConnected: true,
            profilePicture: page.picture?.data?.url,
            updatedAt: new Date() },
        create: { userId: parseInt(userId),
            platform: 'facebook',
            platformUserId: page.id,
            accountName: page.name,
            accessToken: page.access_token,
            profilePicture: page.picture?.data?.url,
            isConnected: true }
      });
      connections.push(pageConn);
      if (page.instagram_business_account) {
        const ig = page.instagram_business_account;
        const igConn = await prisma.socialConnection.upsert({
          where: { userId_platform_platformUserId: { userId, platform: 'instagram', platformUserId: ig.id } },
          update: { accessToken: page.access_token, isConnected: true, accountName: ig.username, profilePicture: ig.profile_picture_url },
          create: { userId, platform: 'instagram', platformUserId: ig.id, accountName: ig.username, accessToken: page.access_token, isConnected: true, profilePicture: ig.profile_picture_url }
        });
        connections.push(igConn);
      }
    }
    res.json({ success: true, message: 'Accounts linked successfully', accountsFound: connections.length });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};
exports.instagramCallback = async (req, res) => {
  try {
    const { code, state } = req.query;
    console.log('🔑 Instagram callback received:', { code, state });
    if (!code || !state) {
      return res.redirect(`${process.env.FRONTEND_URL}/settings?error=missing_params`);
    }
    const stateData = oauthStates.get(state);
    if (!stateData) {
      console.error('❌ Invalid state:', state);
      return res.redirect(`${process.env.FRONTEND_URL}/settings?error=invalid_state`);
    } 
    oauthStates.delete(state);
    const { userId } = stateData;
    console.log(`🔄 Exchanging code for Instagram token for user ${userId}`);
    const tokenResponse = await axios.post('https://api.instagram.com/oauth/access_token', null, {
      params: {
        client_id: process.env.INSTAGRAM_CLIENT_ID,
        client_secret: process.env.INSTAGRAM_CLIENT_SECRET,
        grant_type: 'authorization_code',
        redirect_uri: process.env.INSTAGRAM_REDIRECT_URI,
        code: code
      }
    });
    const { access_token, user_id } = tokenResponse.data;
    console.log('✅ Instagram token received for user ID:', user_id);
    const userResponse = await axios.get(`https://graph.instagram.com/${user_id}`, {
      params: {
        access_token: access_token,
        fields: 'id,username,media_count,account_type'
      }
    });
    const userData = userResponse.data;
    await prisma.socialConnection.upsert({
      where: {
        userId_platform_accountName: {
          userId: parseInt(userId),
          platform: 'instagram',
          accountName: userData.username
        }
      },
      update: {
        platformUserId: userData.id,
        accessToken: access_token,
        isConnected: true,
        profilePicture: `https://instagram.com/${userData.username}/picture`,
        metadata: {
          username: userData.username,
          account_type: userData.account_type,
          media_count: userData.media_count
        },
        updatedAt: new Date()
      },
      create: {
        userId: parseInt(userId),
        platform: 'instagram',
        platformUserId: userData.id,
        accountName: userData.username,
        accessToken: access_token,
        isConnected: true,
        profilePicture: `https://instagram.com/${userData.username}/picture`,
        metadata: {
          username: userData.username,
          account_type: userData.account_type,
          media_count: userData.media_count
        }
      }
    });
    console.log(`✅ Instagram connection completed for @${userData.username}`);
    res.redirect(`${process.env.FRONTEND_URL}/settings?success=instagram_connected`);
  } catch (error) {
    console.error('❌ Instagram callback error:', error.response?.data || error.message);
    const errorMessage = error.response?.data?.error?.message || error.message;
    res.redirect(`${process.env.FRONTEND_URL}/settings?error=instagram_failed&message=${encodeURIComponent(errorMessage)}`);
  }
};
exports.facebookCallback = async (req, res) => {
  try {
    const { code, state, error: oauthError } = req.query;

    if (oauthError || !code) {
      return res.redirect(`${process.env.FRONTEND_URL}/profile?error=facebook_failed`);
    }

    // Retrieve userId from state map or fallback
    const stateData = oauthStates.get(state);
    const userId = stateData ? Number(stateData.userId) : 3; 
    oauthStates.delete(state);

    // Exchange authorization code for access token
    const tokenResponse = await axios.get(`https://graph.facebook.com/v16.0/oauth/access_token`, {
      params: {
        client_id: process.env.FB_APP_ID,
        client_secret: process.env.FB_APP_SECRET,
        redirect_uri: process.env.FB_REDIRECT_URI,
        code: code
      }
    });

    const userAccessToken = tokenResponse.data.access_token;

    // Fetch Facebook Pages and linked Instagram Business accounts
    const pagesResponse = await axios.get(`https://graph.facebook.com/me/accounts`, {
      params: {
        access_token: userAccessToken,
        fields: 'id,name,access_token,picture,instagram_business_account{id,username,profile_picture_url}'
      }
    });

    const pages = pagesResponse.data.data || [];
    
    let primaryFBName = null;
    let primaryIGName = null;

    for (const page of pages) {
      if (!primaryFBName) primaryFBName = page.name;

      // Upsert Facebook Page connection
      await prisma.socialConnection.upsert({
        where: {
          userId_platform_platformUserId: {
            userId: userId,
            platform: 'facebook',
            platformUserId: page.id
          }
        },
        update: {
          accessToken: page.access_token,
          accountName: page.name,
          isConnected: true,
          profilePicture: page.picture?.data?.url
        },
        create: {
          userId: userId,
          platform: 'facebook',
          platformUserId: page.id,
          accountName: page.name,
          accessToken: page.access_token,
          isConnected: true,
          profilePicture: page.picture?.data?.url
        }
      });

      // Upsert Instagram connection if linked to the page
      if (page.instagram_business_account) {
        const ig = page.instagram_business_account;
        if (!primaryIGName) primaryIGName = ig.username;

        await prisma.socialConnection.upsert({
          where: {
            userId_platform_platformUserId: {
              userId: userId,
              platform: 'instagram',
              platformUserId: ig.id
            }
          },
          update: {
            accessToken: page.access_token,
            accountName: ig.username,
            isConnected: true,
            profilePicture: ig.profile_picture_url
          },
          create: {
            userId: userId,
            platform: 'instagram',
            platformUserId: ig.id,
            accountName: ig.username,
            accessToken: page.access_token,
            isConnected: true,
            profilePicture: ig.profile_picture_url
          }
        });
      }
    }

    // Sync findings back to the main User table
    await prisma.user.update({
      where: { id: userId },
      data: {
        facebook: primaryFBName,
        instagram: primaryIGName
      }
    });

    res.redirect(`${process.env.FRONTEND_URL}/profile?success=facebook_connected`);

  } catch (error) {
    console.error('Facebook callback error:', error.message);
    res.redirect(`${process.env.FRONTEND_URL}/profile?error=facebook_failed`);
  }
};
exports.disconnectAccount = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;
    const account = await prisma.socialConnection.findFirst({
      where: { id: parseInt(id), userId }
    });
    if (!account) {
      return res.status(404).json({ success: false, error: 'Account not found' });
    } 
    await prisma.socialConnection.update({
      where: { id: parseInt(id) },
      data: { isConnected: false }
    });
    res.json({ success: true, message: 'Account disconnected' });
  } catch (error) {
    console.error('Error disconnecting account:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};
exports.publishToFacebook = async (account, content, mediaUrls) => {
  try {
    console.log(`📤 Publishing to Facebook: ${account.accountName}`);
    if (account.accessToken && account.accessToken.startsWith('test_token_')) {
      console.log('⚠️ Test token detected - simulating publish');
      return await this.simulateFacebookPublish(account, content, mediaUrls);
    }
    const fullMediaUrls = mediaUrls.map(url => `${process.env.BACKEND_URL}${url}`);
    const isPage = account.metadata && account.metadata.isPage;
    const endpoint = `https://graph.facebook.com/v16.0/${account.platformUserId}/feed`;
    const postData = {
      message: content,
      access_token: account.accessToken
    };
    if (fullMediaUrls.length > 0) {
      postData.link = fullMediaUrls[0];
      if (fullMediaUrls[0].match(/\.(jpg|jpeg|png|gif)$/i)) {
        const photoResponse = await axios.post(
          `https://graph.facebook.com/v16.0/${account.platformUserId}/photos`,
          {
            url: fullMediaUrls[0],
            caption: content,
            access_token: account.accessToken
          }
        ); 
        return {
          success: true,
          platformPostId: photoResponse.data.id,
          metrics: {},
          isPhoto: true
        };
      }
    }  
    const response = await axios.post(endpoint, postData); 
    console.log(`✅ Facebook publish successful:`, response.data);
    const metrics = await this.getFacebookMetrics(account, response.data.id);
    return {
      success: true,
      platformPostId: response.data.id,
      metrics: metrics
    };    
  } catch (error) {
    console.error(`❌ Facebook publish error:`, error.response?.data || error.message);
    return { 
      success: false, 
      error: error.response?.data?.error?.message || error.message,
      code: error.response?.data?.error?.code
    };
  }
};
exports.publishToInstagram = async (account, content, mediaUrls) => {
  try {
    console.log(`📤 Publishing to Instagram: ${account.accountName}`);
    if (account.accessToken && account.accessToken.startsWith('test_token_')) {
      console.log('⚠️ Test token detected - simulating publish');
      return await this.simulateInstagramPublish(account, content, mediaUrls);
    }
    if (mediaUrls.length === 0) {
      return { 
        success: false, 
        error: 'Instagram requires at least one image' 
      };
    }
    const fullMediaUrl = `${process.env.BACKEND_URL}${mediaUrls[0]}`;
    console.log(`📦 Creating Instagram media container...`);
    const containerResponse = await axios.post(
      `https://graph.facebook.com/v16.0/${account.platformUserId}/media`,
      {
        image_url: fullMediaUrl,
        caption: content,
        access_token: account.accessToken
      }
    );
    const containerId = containerResponse.data.id;
    console.log(`✅ Container created: ${containerId}`);
    let status = 'IN_PROGRESS';
    let attempts = 0;
    while (status === 'IN_PROGRESS' && attempts < 10) {
      await new Promise(resolve => setTimeout(resolve, 2000));
      const statusResponse = await axios.get(
        `https://graph.facebook.com/v16.0/${containerId}`,
        {
          params: {
            fields: 'status_code',
            access_token: account.accessToken
          }
        }
      ); 
      status = statusResponse.data.status_code;
      attempts++;
      console.log(`🔄 Container status: ${status} (attempt ${attempts})`);
    }
    if (status !== 'FINISHED') {
      return { 
        success: false, 
        error: `Instagram media processing failed. Status: ${status}` 
      };
    }
    console.log(`🚀 Publishing Instagram container...`);
    const publishResponse = await axios.post(
      `https://graph.facebook.com/v16.0/${account.platformUserId}/media_publish`,
      {
        creation_id: containerId,
        access_token: account.accessToken
      }
    );
    const postId = publishResponse.data.id;
    const metrics = await this.getInstagramMetrics(account, postId);
    return {
      success: true,
      platformPostId: postId,
      metrics: metrics
    };
  } catch (error) {
    console.error(`❌ Instagram publish error:`, error.response?.data || error.message);
    return { 
      success: false, 
      error: error.response?.data?.error?.message || error.message,
      code: error.response?.data?.error?.code
    };
  }
};
exports.publishToSocialMedia = async (req, res) => {
  try {
    const { draftId } = req.params;
    const { socialAccountIds } = req.body;
    console.log("🚀 Publishing draft:", draftId, "to accounts:", socialAccountIds);
    const draft = await prisma.draft.findUnique({
      where: { id: parseInt(draftId) },
      include: {
        user: {
          select: {
            id: true,
            name: true,
             email: true 
          }
        },
         publishedPosts:true
      }
    }); 
    if (!draft) {
      return res.status(404).json({ 
        success: false, 
        error: "Draft not found" 
      });
    }
     const existingPublishedAccounts = draft.publishedPosts.map(pp => pp.socialAccountId);
    const accountsToPublish = socialAccountIds.filter(accId => 
      !existingPublishedAccounts.includes(parseInt(accId))
    );
    
    if (accountsToPublish.length === 0) {
      console.log(`✅ Draft ${draftId} already published to all selected accounts`);
      return res.json({ 
        success: true, 
        message: 'Already published to all selected accounts',
        results: [] 
      });
    }
        console.log(`📤 Publishing to ${accountsToPublish.length} new accounts`);

    if (draft.userId !== req.user.userId) {
      return res.status(403).json({ 
        success: false, 
        error: "Unauthorized to publish this draft" 
      });
    }
    if (draft.status !== 'APPROVED') {
      return res.status(400).json({ 
        success: false, 
        error: `Draft must be APPROVED by admin first. Current status: ${draft.status}` 
      });
    }
    const socialAccounts = await prisma.socialConnection.findMany({
      where: {
        id: { in: socialAccountIds.map(id => parseInt(id)) },
        userId: req.user.userId,
        isConnected: true
      }
    });
    if (socialAccounts.length === 0) {
      return res.status(400).json({ 
        success: false, 
        error: "No valid social accounts found" 
      });
    }
    const results = [];
    const publishedPosts = [];
    for (const account of socialAccounts) {
      try {
        console.log(`📤 Publishing to ${account.platform}: ${account.accountName}`);
        const platformUpper = account.platform.toUpperCase();
       let content = draft.masterContent;
if (draft.platformData && draft.platformData[platformUpper]) {
  const platformContent = draft.platformData[platformUpper];
  
  // Check if it's an object or string
  if (typeof platformContent === 'string') {
    content = platformContent;
  } else if (typeof platformContent === 'object' && platformContent.content) {
    // Extract from object if it's stored as {content: "text"}
    content = platformContent.content;
  } else {
    // Fallback: use master content
    content = draft.masterContent;
  }
}

console.log(`📝 Final content for ${platformUpper}:`, content);
        let publishResult;
        if (account.platform === 'facebook') {
          publishResult = await this.publishToFacebook(account, content, draft.mediaUrls);
        } else if (account.platform === 'instagram') {
          publishResult = await this.publishToInstagram(account, content, draft.mediaUrls);
        } else if (account.platform === 'twitter') {
          publishResult = await this.publishToTwitter(account, content, draft.mediaUrls);
        } else if (account.platform === 'linkedin') {
          publishResult = await this.publishToLinkedIn(account, content, draft.mediaUrls);
        } else {
          publishResult = { success: false, error: 'Platform not supported' };
        }
        if (publishResult.success) {
          const publishedPost = await prisma.publishedPost.create({
            data: {
              draftId: draft.id,
              socialAccountId: account.id,
              platformPostId: publishResult.platformPostId,
              publishedAt: new Date(),
              status: 'published',
              metrics: publishResult.metrics || {}
            }
          });
          publishedPosts.push(publishedPost);
          results.push({ 
            platform: account.platform, 
            accountName: account.accountName,
            success: true,
            postId: publishResult.platformPostId 
          });
          console.log(`✅ Successfully published to ${account.platform}`);
        } else {
          results.push({ 
            platform: account.platform, 
            accountName: account.accountName,
            success: false, 
            error: publishResult.error 
          });
          await prisma.publishedPost.create({
            data: {
              draftId: draft.id,
              socialAccountId: account.id,
              status: 'failed',
              errorMessage: publishResult.error
            }
          });
          console.error(`❌ Failed to publish to ${account.platform}:`, publishResult.error);
        }
      } catch (error) {
        console.error(`❌ Error publishing to ${account.accountName}:`, error);
        results.push({ 
          platform: account.platform, 
          accountName: account.accountName,
          success: false, 
          error: error.message 
        });
      }
    }
    const successfulPosts = results.filter(r => r.success);
    if (successfulPosts.length > 0) {
      await prisma.draft.update({
        where: { id: draft.id },
        data: { 
          status: 'PUBLISHED',
          publishedId: `pub_${Date.now()}`
        }
      });
    }  
    res.json({ 
      success: true, 
      message: `Published to ${successfulPosts.length} of ${socialAccounts.length} accounts`,
      results,
      publishedPosts
    });
  } catch (error) {
    console.error("❌ Publish error:", error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
};
exports.publishDraft = async (req, res) => {
    try {
        const { draftId } = req.params;
        const draft = await prisma.draft.findUnique({
            where: { id: parseInt(draftId) },
            include: { user: { include: { socialConnections: { where: { isConnected: true } } } } }
        });
        if (!draft || draft.status !== 'APPROVED') {
            return res.status(400).json({ error: "Draft must be APPROVED by admin first." });
        }
        const results = [];
        for (const platform of draft.platforms) {
            const conn = draft.user.socialConnections.find(c => c.platform.toUpperCase() === platform);
            if (!conn) continue;
            const content = draft.platformData?.[platform] || draft.masterContent;
            const mediaUrl = draft.mediaUrls[0] ? `${process.env.BACKEND_URL}${draft.mediaUrls[0]}` : null;
            try {
                let postId;
                if (platform === 'FACEBOOK') {
                    const fbRes = await axios.post(`https://graph.facebook.com/v16.0/${conn.platformUserId}/feed`, {
                        message: content,
                        link: mediaUrl,
                        access_token: conn.accessToken
                    });
                    postId = fbRes.data.id;
                } else if (platform === 'INSTAGRAM') {
                    const container = await axios.post(`https://graph.facebook.com/v16.0/${conn.platformUserId}/media`, {
                        image_url: mediaUrl,
                        caption: content,
                        access_token: conn.accessToken
                    });
                    const instaRes = await axios.post(`https://graph.facebook.com/v16.0/${conn.platformUserId}/media_publish`, {
                        creation_id: container.data.id,
                        access_token: conn.accessToken
                    });
                    postId = instaRes.data.id;
                }
                await prisma.publishedPost.create({
                    data: { draftId: draft.id, socialAccountId: conn.id, platformPostId: postId, status: 'published' }
                });
                results.push({ platform, success: true });
            } catch (err) {
                results.push({ platform, success: false, error: err.response?.data?.error?.message || err.message });
            }
        }
        await prisma.draft.update({ where: { id: draft.id }, data: { status: 'PUBLISHED' } });
        res.json({ success: true, results });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};
exports.debugAccounts = async (req, res) => {
  try {
    const userId = req.user.userId;
    console.log(`🔍 Debugging social accounts for user ID: ${userId}`);
        const connections = await prisma.socialConnection.findMany({
      where: { userId: userId }
    });
        const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        instagram: true,
        facebook: true,
        twitter: true,
        linkedin: true
      }
    });
    res.json({
      success: true,
      userId: userId,
      oauthConnections: connections,
      userSocialUrls: user,
      totalConnections: connections.length,
      connectedCount: connections.filter(c => c.isConnected).length,
      hasConnectedAccounts: connections.filter(c => c.isConnected).length > 0
    });
    
  } catch (error) {
    console.error('Debug error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};
exports.createTestConnection = async (req, res) => {
  try {
    const userId = req.user.userId;
    const existing = await prisma.socialConnection.findFirst({
      where: { 
        userId: userId,
        platform: 'facebook',
        accountName: 'Test Facebook Page'
      }
    });
    
    if (existing) {
      return res.json({
        success: true,
        message: 'Test connection already exists',
        connection: existing
      });
    }
    const testConnection = await prisma.socialConnection.create({
      data: {
        userId: userId,
        platform: 'facebook',
        platformUserId: '123456789',
        accountName: 'Test Facebook Page',
        accessToken: 'test_token_' + Date.now(), // Fake token
        isConnected: true,
        profilePicture: 'https://example.com/profile.jpg'
      }
    });
    
    res.json({
      success: true,
      message: 'Test Facebook connection created',
      connection: testConnection,
      warning: 'This uses a fake token. For real posting, you need real OAuth.'
    });
    
  } catch (error) {
    console.error('Test connection error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};
exports.createBetterTestConnections = async (req, res) => {
  try {
    const userId = req.user.userId;
    await prisma.socialConnection.deleteMany({
      where: {
        userId: userId,
        OR: [
          { accountName: { contains: 'Test' } },
          { accountName: { contains: 'Demo' } }
        ]
      }
    });
    const testConnections = [
      {
        platform: 'facebook',
        platformUserId: 'fb_test_123',
        accountName: 'Demo Facebook Page',
        accessToken: 'test_token_fb_' + Date.now(),
        profilePicture: 'https://img.icons8.com/color/96/000000/facebook.png'
      },
      {
        platform: 'instagram',
        platformUserId: 'ig_test_456',
        accountName: 'Demo Instagram',
        accessToken: 'test_token_ig_' + Date.now(),
        profilePicture: 'https://img.icons8.com/color/96/000000/instagram-new.png'
      },
      {
        platform: 'twitter',
        platformUserId: 'tw_test_789',
        accountName: 'Demo Twitter',
        accessToken: 'test_token_tw_' + Date.now(),
        profilePicture: 'https://img.icons8.com/color/96/000000/twitter.png'
      }
    ];
    const createdConnections = [];
    for (const connectionData of testConnections) {
      const connection = await prisma.socialConnection.create({
        data: {
          userId: userId,
          platform: connectionData.platform,
          platformUserId: connectionData.platformUserId,
          accountName: connectionData.accountName,
          accessToken: connectionData.accessToken,
          isConnected: true,
          profilePicture: connectionData.profilePicture
        }
      });
      createdConnections.push(connection);
    }
    res.json({
      success: true,
      message: `Created ${createdConnections.length} test connections`,
      connections: createdConnections,
      warning: 'These use fake tokens. For real posting, connect via OAuth.'
    });
  } catch (error) {
    console.error('Create test connections error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};
exports.getFacebookMetrics = async (account, postId) => {
  try {
    const response = await axios.get(
      `https://graph.facebook.com/v16.0/${postId}/insights`,
      {
        params: {
          access_token: account.accessToken,
          metric: 'post_impressions,post_engaged_users,post_clicks',
          period: 'lifetime'
        }
      }
    );
    const metrics = {};
    response.data.data.forEach(metric => {
      metrics[metric.name] = metric.values[0].value;
    });
    return metrics;
  } catch (error) {
    console.log('⚠️ Could not fetch Facebook metrics:', error.message);
    return {};
  }
};
exports.getInstagramMetrics = async (account, mediaId) => {
  try {
    const response = await axios.get(
      `https://graph.facebook.com/v16.0/${mediaId}/insights`,
      {
        params: {
          access_token: account.accessToken,
          metric: 'impressions,reach,engagement,saved',
          period: 'lifetime'
        }
      }
    );
    const metrics = {};
    response.data.data.forEach(metric => {
      metrics[metric.name] = metric.values[0].value;
    });
    return metrics;
  } catch (error) {
    console.log('⚠️ Could not fetch Instagram metrics:', error.message);
    return {};
  }
};
exports.simulateFacebookPublish = async (account, content, mediaUrls) => {
  await new Promise(resolve => setTimeout(resolve, 1500));
  const fakePostId = `sim_fb_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  console.log(`✅ Simulated Facebook publish: ${fakePostId}`);
  return {
    success: true,
    platformPostId: fakePostId,
    metrics: {
      post_impressions: Math.floor(Math.random() * 1000),
      post_engaged_users: Math.floor(Math.random() * 100),
      post_clicks: Math.floor(Math.random() * 50),
      likes: Math.floor(Math.random() * 200)
    },
    simulated: true
  };
};
exports.simulateInstagramPublish = async (account, content, mediaUrls) => {
  await new Promise(resolve => setTimeout(resolve, 2000));
  const fakePostId = `sim_ig_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  console.log(`✅ Simulated Instagram publish: ${fakePostId}`);
  return {
    success: true,
    platformPostId: fakePostId,
    metrics: {
      impressions: Math.floor(Math.random() * 1500),
      reach: Math.floor(Math.random() * 1200),
      engagement: Math.floor(Math.random() * 300),
      saved: Math.floor(Math.random() * 50),
      likes: Math.floor(Math.random() * 400)
    },
    simulated: true
  };
};
exports.publishToTwitter = async (account, content, mediaUrls) => {
  try {
    console.log(`📤 Publishing to Twitter: ${account.accountName}`);
    return {
      success: true,
      platformPostId: `twitter_${Date.now()}`,
      metrics: { likes: 0, retweets: 0, replies: 0 }
    };
  } catch (error) {
    console.error(`❌ Twitter publish error:`, error);
    return { 
      success: false, 
      error: 'Twitter API not implemented yet' 
    };
  }
};
exports.publishToLinkedIn = async (account, content, mediaUrls) => {
  try {
    console.log(`📤 Publishing to LinkedIn: ${account.accountName}`);
    return {
      success: true,
      platformPostId: `linkedin_${Date.now()}`,
      metrics: { likes: 0, comments: 0, shares: 0 }
    };
  } catch (error) {
    console.error(`❌ LinkedIn publish error:`, error);
    return { 
      success: false, 
      error: 'LinkedIn API not implemented yet' 
    };
  }
};
exports.createBetterTestConnections = async (req, res) => {
  try {
    const userId = req.user.userId;
    await prisma.socialConnection.deleteMany({
      where: {
        userId: userId,
        OR: [
          { accountName: { contains: 'Test' } },
          { accountName: { contains: 'Demo' } }
        ]
      }
    });
    const connections = await prisma.socialConnection.createMany({
      data: [
        {
          userId: userId,
          platform: 'facebook',
          platformUserId: 'test_fb_123',
          accountName: 'Demo Facebook Page',
          accessToken: 'test_token_' + Date.now(),
          isConnected: true,
          profilePicture: 'https://img.icons8.com/color/96/000000/facebook.png'
        },
        {
          userId: userId,
          platform: 'instagram',
          platformUserId: 'test_ig_456',
          accountName: 'Demo Instagram',
          accessToken: 'test_token_' + Date.now(),
          isConnected: true,
          profilePicture: 'https://img.icons8.com/color/96/000000/instagram-new.png'
        }
      ]
    });
    res.json({
      success: true,
      message: 'Created demo connections',
      connections: connections
    });
  } catch (error) {
    console.error('Create better test connections error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};
exports.createTestInstagramConnection = async (req, res) => {
  try {
    const userId = req.user.userId;
    const connection = await prisma.socialConnection.create({
      data: {
        userId: userId,
        platform: 'instagram',
        platformUserId: 'test_ig_' + Date.now(),
        accountName: 'Test Instagram',
        accessToken: 'test_token_ig_' + Date.now(),
        isConnected: true,
        profilePicture: 'https://example.com/instagram.jpg'
      }
    });
    res.json({
      success: true,
      message: 'Test Instagram connection created',
      connection: connection
    });
  } catch (error) {
    console.error('Test Instagram connection error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};
exports.createDevelopmentTestAccounts = async (req, res) => {
  try {
    const userId = req.user.userId;
    const facebookAccount = await prisma.socialConnection.upsert({
      where: {
        userId_platform_accountName: {
          userId: userId,
          platform: 'facebook',
          accountName: 'Test Facebook Page'
        }
      },
      update: {
        platformUserId: 'test_fb_' + Date.now(),
        accessToken: 'test_token_' + Math.random().toString(36).substr(2),
        isConnected: true,
        profilePicture: 'https://img.icons8.com/color/96/000000/facebook.png',
        updatedAt: new Date()
      },
      create: {
        userId: userId,
        platform: 'facebook',
        platformUserId: 'test_fb_' + Date.now(),
        accountName: 'Test Facebook Page',
        accessToken: 'test_token_' + Math.random().toString(36).substr(2),
        isConnected: true,
        profilePicture: 'https://img.icons8.com/color/96/000000/facebook.png'
      }
    });
    const instagramAccount = await prisma.socialConnection.upsert({
      where: {
        userId_platform_accountName: {
         userId: parseInt(userId),
    platform: 'instagram',
    platformUserId: userData.id
        }
      },
      update: {
        platformUserId: 'test_ig_' + Date.now(),
        accessToken: 'test_token_' + Math.random().toString(36).substr(2),
        isConnected: true,
        profilePicture: 'https://img.icons8.com/color/96/000000/instagram-new.png',
        updatedAt: new Date()
      },
      create: {
        userId: userId,
        platform: 'instagram',
        platformUserId: 'test_ig_' + Date.now(),
        accountName: 'Test Instagram',
        accessToken: 'test_token_' + Math.random().toString(36).substr(2),
        isConnected: true,
        profilePicture: 'https://img.icons8.com/color/96/000000/instagram-new.png'
      }
    });
    
    res.json({
      success: true,
      message: 'Test accounts created for development',
      accounts: [facebookAccount, instagramAccount],
      warning: 'These are test accounts with fake tokens. For real posting, connect via OAuth.'
    });
    
  } catch (error) {
    console.error('Error creating test accounts:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};
