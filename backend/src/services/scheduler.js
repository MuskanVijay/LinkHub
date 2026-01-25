// src/services/scheduler.js - FIXED VERSION WITHOUT FAILED STATUS
const cron = require('node-cron');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

cron.schedule('* * * * *', async () => {
    console.log('🔍 Checking for scheduled posts...');
    const now = new Date();
    
    try {
        // Find APPROVED or SCHEDULED posts that are due
        const scheduledDrafts = await prisma.draft.findMany({
            where: {
                status: {
                    in: ['APPROVED', 'SCHEDULED']
                },
                scheduledAt: {
                    lte: now,        // Time has passed
                    not: null
                }
            },
            include: {
                user: {
                    select: { id: true, name: true, email: true }
                },
                publishedPosts: true
            }
        });
        
        console.log(`📅 Found ${scheduledDrafts.length} scheduled posts ready to publish`);
        
        if (scheduledDrafts.length === 0) {
            console.log('✅ No posts to publish right now.');
            return;
        }
        
        const socialController = require('../controllers/socialController');
        
        for (const draft of scheduledDrafts) {
            try {
                // Check which accounts haven't been published to yet
                const analytics = draft.analytics || {};
                const socialAccountIds = analytics.socialAccountIds || [];
                
                const publishedAccountIds = draft.publishedPosts.map(pp => pp.socialAccountId);
                const accountsToPublish = socialAccountIds.filter(accId => 
                    !publishedAccountIds.includes(accId)
                );
                
                if (accountsToPublish.length === 0) {
                    console.log(`✅ Draft ${draft.id} already published to all accounts, updating status to PUBLISHED`);
                    
                    // Update status to PUBLISHED
                    await prisma.draft.update({
                        where: { id: draft.id },
                        data: { 
                            status: 'PUBLISHED',
                            publishedAt: new Date()
                        }
                    });
                    continue;
                }
                
                console.log(`🚀 Publishing scheduled draft: ${draft.id} to ${accountsToPublish.length} accounts`);
                
                // Create mock request
                const mockReq = {
                    params: { draftId: draft.id.toString() },
                    body: { 
                        socialAccountIds: accountsToPublish,
                        immediate: true 
                    },
                    user: { 
                        userId: draft.userId,
                        id: draft.userId 
                    }
                };
                
                // Call publishToSocialMedia directly
                let publishSuccess = false;
                let publishError = null;
                
                try {
                    // Use a Promise to wait for publishing
                    const publishPromise = new Promise((resolve, reject) => {
                        const mockRes = {
                            json: (data) => {
                                console.log(`📤 Publishing response for draft ${draft.id}:`, data);
                                if (data.success) {
                                    publishSuccess = true;
                                    resolve(data);
                                } else {
                                    publishError = data.error || 'Unknown error';
                                    reject(new Error(publishError));
                                }
                            },
                            status: (code) => ({
                                json: (data) => {
                                    console.log(`📤 Status ${code} for draft ${draft.id}:`, data);
                                    if (code >= 200 && code < 300 && data.success) {
                                        publishSuccess = true;
                                        resolve(data);
                                    } else {
                                        publishError = data.error || `HTTP ${code}`;
                                        reject(new Error(publishError));
                                    }
                                }
                            })
                        };
                        
                        // Call the controller
                        socialController.publishToSocialMedia(mockReq, mockRes)
                            .catch(error => {
                                console.error(`❌ Publishing error for draft ${draft.id}:`, error);
                                publishError = error.message;
                                reject(error);
                            });
                    });
                    
                    await publishPromise;
                    
                } catch (error) {
                    console.error(`❌ Failed to publish draft ${draft.id}:`, error);
                    publishError = error.message;
                }
                
                // Update status based on publishing result
                if (publishSuccess) {
                    // Successfully published to some accounts
                    await prisma.draft.update({
                        where: { id: draft.id },
                        data: { 
                            status: 'PUBLISHED',
                            publishedAt: new Date()
                        }
                    });
                    console.log(`✅ Draft ${draft.id} published successfully, status updated to PUBLISHED`);
                } else {
                    // Failed to publish - update to REJECTED instead of FAILED
                    await prisma.draft.update({
                        where: { id: draft.id },
                        data: { 
                            status: 'REJECTED',  // Use REJECTED instead of FAILED
                            rejectionReason: `Scheduled publishing failed: ${publishError || 'Unknown error'}`
                        }
                    });
                    console.log(`❌ Draft ${draft.id} publishing failed, status updated to REJECTED`);
                }
                
            } catch (error) {
                console.error(`❌ Error processing draft ${draft.id}:`, error);
                
                // Update to REJECTED status with error details
                await prisma.draft.update({
                    where: { id: draft.id },
                    data: { 
                        status: 'REJECTED',  // Use REJECTED instead of FAILED
                        rejectionReason: `Scheduler error: ${error.message.substring(0, 200)}`
                    }
                });
                console.log(`⚠️ Draft ${draft.id} marked as REJECTED due to error`);
            }
        }
        
    } catch (error) {
        console.error('❌ Scheduler main loop error:', error);
    }
});

console.log('⏰ Scheduler started. Running every minute to check scheduled posts.');